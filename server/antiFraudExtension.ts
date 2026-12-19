import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import {
  clearUnitThrottle,
  DEFAULT_FRAUD_RULES,
  dispatchAntiFraudNotification,
  ensureAntiFraudStoreState,
  hashPseudonym,
  isUnitTemporarilyThrottled,
  pruneExpiredAntiFraudStoreRecords,
  sanitizeTelemetryText,
  type FraudBlacklistEntry,
  type FraudRuleConfig,
} from './antiFraudEngine.ts';
import {
  hasDatabaseUrl,
  pgPruneExpiredAntiFraudLogs,
  txResolveRevenueValidation,
} from './db.ts';

export interface AntiFraudExtensionDeps {
  app: Express;
  platformStore: Record<string, any>;
  scheduleSaveStore: () => void;
  saveStoreNow?: () => void;
  pgDb: {
    query: <T extends Record<string, any> = any>(sql: string, params?: any[]) => Promise<{ rows: T[]; rowCount: number | null }>;
    pgUpsertNotification: (item: Record<string, any>, runner?: any) => Promise<void>;
    pgUpsertUser: (u: Record<string, any>, runner?: any) => Promise<void>;
    pgInsertAuditLog?: (entry: Record<string, any>, runner?: any) => Promise<void>;
    isTransactionalTestHarness?: boolean;
  };
  verifyFirebaseTokenDetails: (idToken: string) => Promise<{ uid: string; email: string; emailVerified: boolean } | null>;
  resolveAdminActor: (req: Request) => Promise<{
    authorized: boolean;
    actorRole: string;
    isSuperAdmin: boolean;
    uid: string;
    email: string;
    username: string;
  } | null>;
  broadcastRealtime?: (target: 'all' | 'admin' | `user:${string}`, type: string, data: any) => void;
}

const RULE_REASON_LABELS: Record<string, string> = {
  valid_traffic: 'Trafik valid & terverifikasi',
  automated_bot_traffic: 'Bot / crawler otomatis terdeteksi',
  headless_browser: 'Browser headless / WebDriver terdeteksi',
  automated_clicking: 'Klik otomatis super-cepat (<180ms)',
  fake_impressions: 'Tayangan tidak memenuhi standar viewability (>=950ms & terlihat)',
  click_injection: 'Indikasi click injection atau token tidak valid',
  click_flooding: 'Lonjakan klik berulang dari sumber yang sama',
  repeated_artificial_visits: 'Kunjungan artifisial berulang',
  traffic_exchange_manipulation: 'Sumber traffic exchange / auto-surf terdeteksi',
  datacenter_traffic: 'IP jaringan cloud / datacenter',
  proxy_vpn_risk: 'Sinyal proxy / VPN (tidak diblokir sendirian)',
  suspicious_referrer: 'Referrer mencurigakan',
  referrer_spoofing: 'Ketidakcocokan origin / referrer domain',
  session_manipulation: 'Manipulasi / rotasi ID sesi abnormal',
  cookie_manipulation: 'Penghindaran cookie dengan sesi berulang',
  suspicious_js_execution: 'Challenge eksekusi JavaScript gagal',
  abnormal_traffic_spikes: 'Lonjakan trafik abnormal pada unit iklan',
  repeated_clicks_suspicious_session: 'Klik berulang pada sesi mencurigakan',
  invalid_advertising_requests: 'Permintaan iklan tidak valid / parameter rusak',
  script_injection: 'Percobaan injeksi skrip / XSS / SQLi diblokir',
  sdk_tracking_manipulation: 'Replay nonce atau manipulasi signature SDK',
  suspicious_traffic_escrow: 'Ditahan sementara di escrow untuk validasi kualitas',
};

function humanReason(code: string): string {
  return RULE_REASON_LABELS[code] || code.replace(/_/g, ' ');
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function attachAntiFraudExtension(deps: AntiFraudExtensionDeps) {
  const {
    app,
    platformStore,
    scheduleSaveStore,
    saveStoreNow,
    pgDb,
    verifyFirebaseTokenDetails,
    resolveAdminActor,
    broadcastRealtime,
  } = deps;

  ensureAntiFraudStoreState(platformStore);

  async function resolveFirebaseUid(req: Request, res: Response): Promise<{ uid: string; email: string } | null> {
    const authHeader = String(req.headers['authorization'] || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Token autentikasi diperlukan.' });
      return null;
    }
    const decoded = await verifyFirebaseTokenDetails(token).catch(() => null);
    if (!decoded?.uid) {
      res.status(401).json({ error: 'Sesi autentikasi tidak valid atau kedaluwarsa.' });
      return null;
    }
    return { uid: decoded.uid, email: decoded.email };
  }

  function recordFraudAuditLog(params: {
    actorId: string;
    actorEmail: string;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string;
    reason: string;
    beforeState?: Record<string, any>;
    afterState?: Record<string, any>;
  }) {
    ensureAntiFraudStoreState(platformStore);
    const now = new Date().toISOString();
    const entry = {
      id: `faud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      reason: sanitizeTelemetryText(params.reason, 500),
      beforeState: params.beforeState || {},
      afterState: params.afterState || {},
      createdAt: now,
    };
    platformStore.fraudAuditLogs.unshift(entry);
    if (platformStore.fraudAuditLogs.length > 2000) platformStore.fraudAuditLogs.length = 2000;
    if (hasDatabaseUrl()) {
      void pgDb
        .query(
          `INSERT INTO fraud_audit_logs (
            id, actor_id, actor_email, actor_role, action, target_type, target_id,
            reason, before_state, after_state, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11)
          ON CONFLICT (id) DO NOTHING`,
          [
            entry.id,
            entry.actorId,
            entry.actorEmail,
            entry.actorRole,
            entry.action,
            entry.targetType,
            entry.targetId,
            entry.reason,
            JSON.stringify(entry.beforeState),
            JSON.stringify(entry.afterState),
            entry.createdAt,
          ]
        )
        .catch(() => {});
    }
    return entry;
  }

  function applyRangeFilter<T extends { createdAt?: string }>(items: T[], dateFrom?: string, dateTo?: string): T[] {
    const fromMs = dateFrom ? new Date(dateFrom).getTime() : NaN;
    const toMs = dateTo ? new Date(dateTo).getTime() + (dateTo.length <= 10 ? 86400000 - 1 : 0) : NaN;
    if (Number.isNaN(fromMs) && Number.isNaN(toMs)) return items;
    return items.filter((item) => {
      const ts = item.createdAt ? new Date(item.createdAt).getTime() : 0;
      if (!Number.isNaN(fromMs) && ts < fromMs) return false;
      if (!Number.isNaN(toMs) && ts > toMs) return false;
      return true;
    });
  }

  // =========================================================================
  // ADMIN ENDPOINTS (/api/admin/anti-fraud/*)
  // =========================================================================

  app.get('/api/admin/anti-fraud/overview', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);

    const validations = (platformStore.trafficValidations || []) as any[];
    const assessments = (platformStore.trafficRiskAssessments || []) as any[];
    const impVals = (platformStore.impressionValidations || []) as any[];
    const clkVals = (platformStore.clickValidations || []) as any[];
    const revVals = (platformStore.revenueValidations || []) as any[];
    const fraudEvents = (platformStore.fraudEvents || []) as any[];
    const investigations = (platformStore.fraudInvestigations || []) as any[];
    const adUnits = Object.values(platformStore.publisherAdUnits || {}) as any[];
    const users = Object.values(platformStore.users || {}) as any[];

    const totalTraffic = validations.length;
    const validTraffic = validations.filter((v) => v.riskCategory === 'valid').length;
    const suspiciousTraffic = validations.filter((v) => v.riskCategory === 'suspicious').length;
    const highRiskTraffic = validations.filter((v) => v.riskCategory === 'high_risk').length;

    const validImpressions = impVals.filter((i) => i.status === 'validated').length;
    const invalidImpressions = impVals.filter((i) => i.status === 'rejected').length;
    const escrowImpressions = impVals.filter((i) => i.status === 'pending_validation' || i.status === 'under_review').length;

    const validClicks = clkVals.filter((c) => c.status === 'validated').length;
    const invalidClicks = clkVals.filter((c) => c.status === 'rejected').length;
    const escrowClicks = clkVals.filter((c) => c.status === 'pending_validation' || c.status === 'under_review').length;

    const botsDetected = assessments.filter((a) => a.botFlag || a.headlessFlag).length;
    const vpnFlagged = assessments.filter((a) => a.vpnOrProxyFlag).length;
    const datacenterFlagged = assessments.filter((a) => a.datacenterFlag).length;

    const totalEscrowHeldUsd = Number(
      users.reduce((s, u) => s + Number(u?.escrowBalance || 0), 0).toFixed(6)
    );
    const pendingRevCount = revVals.filter((r) => r.status === 'pending_validation' || r.status === 'under_review').length;
    const validatedRevenueUsd = Number(
      revVals.filter((r) => r.status === 'validated').reduce((s, r) => s + Number(r.publisherAmountUsd || 0), 0).toFixed(6)
    );
    const rejectedRevenueUsd = Number(
      revVals.filter((r) => r.status === 'rejected' || r.status === 'reversed').reduce((s, r) => s + Number(r.publisherAmountUsd || 0), 0).toFixed(6)
    );

    const cqValues = Object.values(platformStore.campaignTrafficQuality || {}) as any[];
    const advertiserSavingsUsd = Number(
      cqValues.reduce((s, c) => s + Number(c?.protectedSavingsUsd || 0), 0).toFixed(6)
    );
    const advertiserRefundsUsd = Number(
      cqValues.reduce((s, c) => s + Number(c?.adjustedRefundUsd || 0), 0).toFixed(6)
    );

    const throttledUnits = adUnits
      .map((u) => ({ unitId: u.id, unitName: u.name, publisherId: u.userId, ...isUnitTemporarilyThrottled(u.id) }))
      .filter((u) => u.throttled);

    // Signal breakdown strictly computed from real detected events
    const signalMap = new Map<string, { signalType: string; label: string; count: number; highRiskCount: number }>();
    for (const fe of fraudEvents) {
      const k = String(fe.signalType || 'unknown');
      const cur = signalMap.get(k) || { signalType: k, label: humanReason(k), count: 0, highRiskCount: 0 };
      cur.count += 1;
      if (Number(fe.riskScore || 0) >= 70) cur.highRiskCount += 1;
      signalMap.set(k, cur);
    }

    // Hourly quality trend strictly derived from real trafficValidations timestamps (last 24h buckets)
    const nowMs = Date.now();
    const hourBuckets: Array<{ hour: string; valid: number; suspicious: number; highRisk: number }> = [];
    for (let i = 23; i >= 0; i -= 1) {
      const bucketDate = new Date(nowMs - i * 3600000);
      const key = bucketDate.toISOString().slice(0, 13);
      hourBuckets.push({
        hour: `${bucketDate.getUTCHours().toString().padStart(2, '0')}:00`,
        valid: 0,
        suspicious: 0,
        highRisk: 0,
      });
      for (const v of validations) {
        if (String(v.createdAt || '').slice(0, 13) === key) {
          const row = hourBuckets[hourBuckets.length - 1];
          if (v.riskCategory === 'valid') row.valid += 1;
          else if (v.riskCategory === 'suspicious') row.suspicious += 1;
          else row.highRisk += 1;
        }
      }
    }

    return res.json({
      kpis: {
        totalTraffic,
        validTraffic,
        suspiciousTraffic,
        highRiskTraffic,
        qualityScorePct: totalTraffic > 0 ? Number(((validTraffic / totalTraffic) * 100).toFixed(2)) : 100,
        validImpressions,
        invalidImpressions,
        escrowImpressions,
        validClicks,
        invalidClicks,
        escrowClicks,
        botsDetected,
        vpnFlagged,
        datacenterFlagged,
        totalEscrowHeldUsd,
        pendingRevCount,
        validatedRevenueUsd,
        rejectedRevenueUsd,
        advertiserSavingsUsd,
        advertiserRefundsUsd,
        throttledUnitsCount: throttledUnits.length,
        openInvestigationsCount: investigations.filter((inv) => inv.status === 'open' || inv.status === 'investigating').length,
        activeBlacklistCount: (platformStore.fraudBlacklist || []).filter((b: any) => b.active !== false).length,
      },
      throttledUnits,
      signalBreakdown: Array.from(signalMap.values()).sort((a, b) => b.count - a.count),
      hourlyTrend: hourBuckets,
      recentEvents: fraudEvents.slice(0, 15),
    });
  });

  app.get('/api/admin/anti-fraud/traffic', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);

    const type = String(req.query.type || 'all');
    const publisherId = String(req.query.publisherId || '').trim();
    const websiteId = String(req.query.websiteId || '').trim();
    const adUnitId = String(req.query.adUnitId || '').trim();
    const campaignId = String(req.query.campaignId || '').trim();
    const riskCategory = String(req.query.riskCategory || '').trim();
    const validationStatus = String(req.query.validationStatus || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();
    const limit = Math.max(10, Math.min(500, Number(req.query.limit || 150)));

    const assessmentsByVal = new Map<string, any>();
    for (const a of platformStore.trafficRiskAssessments || []) {
      if (a?.validationId) assessmentsByVal.set(String(a.validationId), a);
    }

    let sourceRows: any[] = [];
    if (type === 'impressions') {
      sourceRows = (platformStore.impressionValidations || []).map((iv: any) => ({
        ...iv,
        recordType: 'impression',
        riskCategory: iv.riskScore >= 70 ? 'high_risk' : iv.riskScore >= 30 ? 'suspicious' : 'valid',
        validationStatus: iv.status,
      }));
    } else if (type === 'clicks') {
      sourceRows = (platformStore.clickValidations || []).map((cv: any) => ({
        ...cv,
        recordType: 'click',
        riskCategory: cv.riskScore >= 70 ? 'high_risk' : cv.riskScore >= 30 ? 'suspicious' : 'valid',
        validationStatus: cv.status,
      }));
    } else if (type === 'events') {
      sourceRows = (platformStore.fraudEvents || []).map((fe: any) => ({
        ...fe,
        recordType: 'fraud_event',
        riskCategory: fe.riskScore >= 70 ? 'high_risk' : fe.riskScore >= 30 ? 'suspicious' : 'valid',
      }));
    } else if (type === 'revenue') {
      sourceRows = (platformStore.revenueValidations || []).map((rv: any) => ({
        ...rv,
        recordType: 'revenue',
        riskCategory: rv.riskScore >= 70 ? 'high_risk' : rv.riskScore >= 30 ? 'suspicious' : 'valid',
        validationStatus: rv.status,
      }));
    } else {
      sourceRows = (platformStore.trafficValidations || []).map((tv: any) => {
        const asm = assessmentsByVal.get(String(tv.id)) || {};
        return {
          ...tv,
          recordType: 'validation',
          primaryReason: asm.primaryReason || tv.detectionReasons?.[0] || 'valid_traffic',
          matchedSignals: asm.matchedSignals || [],
          vpnOrProxyFlag: Boolean(asm.vpnOrProxyFlag),
          datacenterFlag: Boolean(asm.datacenterFlag),
          headlessFlag: Boolean(asm.headlessFlag),
          botFlag: Boolean(asm.botFlag),
        };
      });
      if (type === 'bots') {
        sourceRows = sourceRows.filter((r) => r.botFlag || r.headlessFlag);
      } else if (type === 'ip_intel') {
        sourceRows = sourceRows.filter((r) => r.vpnOrProxyFlag || r.datacenterFlag || r.riskScore >= 30);
      }
    }

    sourceRows = applyRangeFilter(sourceRows, dateFrom, dateTo).filter((r) => {
      if (publisherId && String(r.publisherId || '') !== publisherId) return false;
      if (websiteId && String(r.websiteId || '') !== websiteId) return false;
      if (adUnitId && String(r.adUnitId || '') !== adUnitId) return false;
      if (campaignId && String(r.campaignId || '') !== campaignId) return false;
      if (riskCategory && String(r.riskCategory || '') !== riskCategory) return false;
      if (validationStatus && String(r.validationStatus || r.status || '') !== validationStatus) return false;
      if (search) {
        const hay = `${r.id || ''} ${r.publisherId || ''} ${r.adUnitId || ''} ${r.campaignId || ''} ${r.ipHash || ''} ${r.sessionId || ''} ${r.referrerDomain || ''} ${r.primaryReason || r.fraudReason || r.reason || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const users = platformStore.users || {};
    const campaigns = platformStore.campaigns || {};
    const units = platformStore.publisherAdUnits || {};

    const enriched = sourceRows.slice(0, limit).map((r) => ({
      ...r,
      publisherName: users[r.publisherId]?.username || users[r.publisherId]?.email || r.publisherId || '-',
      campaignName: campaigns[r.campaignId]?.name || campaigns[r.campaignId]?.title || r.campaignId || '-',
      unitName: units[r.adUnitId]?.name || r.adUnitId || '-',
      reasonLabel: humanReason(String(r.primaryReason || r.fraudReason || r.reason || 'valid_traffic')),
    }));

    return res.json({ items: enriched, totalMatched: sourceRows.length });
  });

  app.get('/api/admin/anti-fraud/publishers-risk', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);

    const pqMap = platformStore.publisherTrafficQuality || {};
    const users = platformStore.users || {};
    const adUnits = Object.values(platformStore.publisherAdUnits || {}) as any[];
    const revVals = (platformStore.revenueValidations || []) as any[];

    const pubIds = new Set<string>([
      ...Object.keys(pqMap),
      ...Object.values(users)
        .filter((u: any) => Number(u?.escrowBalance || 0) > 0 || u?.role === 'publisher' || u?.role === 'user')
        .map((u: any) => String(u.uid)),
    ]);

    const items: any[] = [];
    for (const pid of pubIds) {
      if (!pid || pid === 'guest') continue;
      const u = users[pid] || {};
      const pq = pqMap[pid];
      const pubUnits = adUnits.filter((un) => String(un.userId) === pid);
      const throttledUnits = pubUnits
        .map((un) => ({ id: un.id, name: un.name, ...isUnitTemporarilyThrottled(un.id) }))
        .filter((x) => x.throttled);
      const pendingEscrowCount = revVals.filter(
        (rv) => rv.publisherId === pid && (rv.status === 'pending_validation' || rv.status === 'under_review')
      ).length;
      if (!pq && Number(u.escrowBalance || 0) === 0 && pendingEscrowCount === 0 && throttledUnits.length === 0) {
        continue;
      }
      items.push({
        publisherId: pid,
        username: u.username || u.fullName || pid,
        email: u.email || '',
        accountStatus: u.status || 'active',
        escrowBalanceUsd: Number(u.escrowBalance || 0),
        availableBalanceUsd: Number(u.availableBalance || 0),
        pendingEscrowCount,
        totalEvents: Number(pq?.totalEvents || 0),
        validEvents: Number(pq?.validEvents || 0),
        suspiciousEvents: Number(pq?.suspiciousEvents || 0),
        invalidEvents: Number(pq?.invalidEvents || 0),
        qualityScore: Number(pq?.qualityScore ?? 100),
        avgRiskScore: Number(pq?.avgRiskScore ?? 0),
        throttled: throttledUnits.length > 0 || Boolean(pq?.throttled),
        throttledUnits,
        lastEventAt: pq?.lastEventAt || u.updatedAt || '',
      });
    }

    items.sort((a, b) => a.qualityScore - b.qualityScore || b.escrowBalanceUsd - a.escrowBalanceUsd);
    return res.json({ items });
  });

  app.get('/api/admin/anti-fraud/reports', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);

    const format = String(req.query.format || 'json').toLowerCase();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();

    const validations = applyRangeFilter((platformStore.trafficValidations || []) as any[], dateFrom, dateTo);
    const fraudEvents = applyRangeFilter((platformStore.fraudEvents || []) as any[], dateFrom, dateTo);
    const revVals = applyRangeFilter((platformStore.revenueValidations || []) as any[], dateFrom, dateTo);

    if (format === 'csv') {
      const headers = [
        'validation_id',
        'created_at',
        'event_scope',
        'traffic_source',
        'publisher_id',
        'ad_unit_id',
        'campaign_id',
        'country',
        'device',
        'risk_score',
        'risk_category',
        'validation_status',
        'decision',
        'reasons',
        'ip_hash_pseudonym',
      ];
      const rows = validations.map((v) =>
        [
          v.id,
          v.createdAt,
          v.eventScope,
          v.trafficSource,
          v.publisherId,
          v.adUnitId,
          v.campaignId,
          v.country,
          v.device,
          v.riskScore,
          v.riskCategory,
          v.validationStatus,
          v.decision,
          Array.isArray(v.detectionReasons) ? v.detectionReasons.join('|') : '',
          v.ipHash,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
      const csvBody = `\uFEFF${headers.join(',')}\n${rows.join('\n')}`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="shortlinku-anti-fraud-report-${new Date().toISOString().slice(0, 10)}.csv"`);
      return res.send(csvBody);
    }

    const bySource: Record<string, { total: number; valid: number; suspicious: number; highRisk: number }> = {};
    const byCountry: Record<string, { total: number; valid: number; invalid: number }> = {};
    for (const v of validations) {
      const src = String(v.trafficSource || 'unknown');
      bySource[src] = bySource[src] || { total: 0, valid: 0, suspicious: 0, highRisk: 0 };
      bySource[src].total += 1;
      if (v.riskCategory === 'valid') bySource[src].valid += 1;
      else if (v.riskCategory === 'suspicious') bySource[src].suspicious += 1;
      else bySource[src].highRisk += 1;

      const cc = String(v.country || 'ID');
      byCountry[cc] = byCountry[cc] || { total: 0, valid: 0, invalid: 0 };
      byCountry[cc].total += 1;
      if (v.riskCategory === 'valid') byCountry[cc].valid += 1;
      else byCountry[cc].invalid += 1;
    }

    return res.json({
      generatedAt: new Date().toISOString(),
      totals: {
        validations: validations.length,
        fraudEvents: fraudEvents.length,
        revenueValidations: revVals.length,
      },
      bySource: Object.entries(bySource).map(([source, st]) => ({ source, ...st })),
      byCountry: Object.entries(byCountry).map(([country, st]) => ({ country, ...st })),
      evidenceSample: fraudEvents.slice(0, 50),
    });
  });

  app.get('/api/admin/anti-fraud/investigations', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);
    return res.json({ items: (platformStore.fraudInvestigations || []).slice(0, 200) });
  });

  app.post('/api/admin/anti-fraud/investigations', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);

    const body = req.body || {};
    const targetType = String(body.targetType || 'publisher');
    const targetId = sanitizeTelemetryText(body.targetId || '', 120);
    const title = sanitizeTelemetryText(body.title || 'Investigasi Kualitas Trafik', 160);
    const summary = sanitizeTelemetryText(body.summary || body.reason || '', 600);
    if (!targetId || summary.length < 5) {
      return res.status(400).json({ error: 'Target ID dan alasan/ringkasan investigasi minimal 5 karakter wajib diisi.' });
    }

    const now = new Date().toISOString();
    const inv = {
      id: `inv_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      targetType,
      targetId,
      publisherId: sanitizeTelemetryText(body.publisherId || (targetType === 'publisher' ? targetId : ''), 120),
      campaignId: sanitizeTelemetryText(body.campaignId || (targetType === 'campaign' ? targetId : ''), 120),
      severity: ['low', 'medium', 'high', 'critical'].includes(body.severity) ? body.severity : 'medium',
      status: 'open',
      title,
      summary,
      evidence: body.evidence && typeof body.evidence === 'object' ? body.evidence : {},
      assignedTo: actor.email,
      resolutionReason: '',
      createdAt: now,
      updatedAt: now,
    };

    platformStore.fraudInvestigations.unshift(inv);
    if (platformStore.fraudInvestigations.length > 500) platformStore.fraudInvestigations.length = 500;

    if (hasDatabaseUrl()) {
      void pgDb
        .query(
          `INSERT INTO fraud_investigations (
            id, target_type, target_id, publisher_id, campaign_id, severity, status, title, summary, evidence_json, assigned_to, created_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$12)`,
          [inv.id, inv.targetType, inv.targetId, inv.publisherId, inv.campaignId, inv.severity, inv.status, inv.title, inv.summary, JSON.stringify(inv.evidence), inv.assignedTo, now]
        )
        .catch(() => {});
    }

    recordFraudAuditLog({
      actorId: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.actorRole,
      action: 'open_investigation',
      targetType: inv.targetType,
      targetId: inv.targetId,
      reason: summary,
      afterState: { investigationId: inv.id, severity: inv.severity },
    });

    dispatchAntiFraudNotification({
      triggerType: 'investigation_opened',
      platformStore,
      publisherId: inv.publisherId || undefined,
      campaignId: inv.campaignId || undefined,
      reason: summary,
      pgUpsertNotification: pgDb.pgUpsertNotification,
      broadcastRealtime,
    });

    (saveStoreNow || scheduleSaveStore)();
    return res.json({ ok: true, investigation: inv });
  });

  app.post('/api/admin/anti-fraud/manual-review', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);

    const body = req.body || {};
    const action = String(body.action || '').trim();
    const reason = sanitizeTelemetryText(body.reason || '', 500);
    const revenueValidationId = sanitizeTelemetryText(body.revenueValidationId || '', 120);
    const validationId = sanitizeTelemetryText(body.validationId || '', 120);
    const adUnitId = sanitizeTelemetryText(body.adUnitId || '', 120);

    if (reason.length < 5) {
      return res.status(400).json({ error: 'Alasan tertulis minimal 5 karakter wajib diisi untuk setiap keputusan review manual.' });
    }

    const allowedActions = [
      'approve_traffic',
      'release_earnings',
      'reject_traffic',
      'confirm_fraud',
      'mark_suspicious',
      'reverse_earnings',
      'unthrottle_unit',
    ];
    if (!allowedActions.includes(action)) {
      return res.status(400).json({ error: 'Aksi review manual tidak dikenali.' });
    }

    if (action === 'unthrottle_unit') {
      if (!adUnitId) return res.status(400).json({ error: 'adUnitId wajib diisi untuk membuka throttle.' });
      clearUnitThrottle(adUnitId, platformStore);
      const audit = recordFraudAuditLog({
        actorId: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.actorRole,
        action: 'unthrottle_unit',
        targetType: 'ad_unit',
        targetId: adUnitId,
        reason,
      });
      (saveStoreNow || scheduleSaveStore)();
      return res.json({ ok: true, action, adUnitId, auditLog: audit });
    }

    // Locate revenue validation item either by ID or by parent validationId
    const revList = (platformStore.revenueValidations || []) as any[];
    const revItem =
      revList.find((r) => revenueValidationId && r.id === revenueValidationId) ||
      revList.find((r) => validationId && r.validationId === validationId) ||
      null;
    const tvItem = (platformStore.trafficValidations || []).find((t: any) => validationId && t.id === validationId) || null;

    const now = new Date().toISOString();
    const round6 = (n: number) => Number(Number(n || 0).toFixed(6));

    // Action: mark_suspicious -> puts traffic/revenue under_review
    if (action === 'mark_suspicious') {
      if (tvItem) {
        tvItem.validationStatus = 'under_review';
        tvItem.riskCategory = 'suspicious';
      }
      if (revItem) {
        if (hasDatabaseUrl()) {
          await txResolveRevenueValidation({
            revenueId: revItem.id,
            action: 'mark_under_review',
            actorId: actor.uid,
            actorRole: actor.actorRole,
            reason,
          }).catch(() => {});
        }
        revItem.status = 'under_review';
        revItem.reason = reason;
        revItem.reviewedBy = actor.email;
        revItem.updatedAt = now;
      }
      const audit = recordFraudAuditLog({
        actorId: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.actorRole,
        action: 'mark_suspicious',
        targetType: revItem ? 'revenue_validation' : 'traffic_validation',
        targetId: revItem?.id || tvItem?.id || validationId || 'unknown',
        reason,
      });
      (saveStoreNow || scheduleSaveStore)();
      return res.json({ ok: true, action, revItem, tvItem, auditLog: audit });
    }

    // For financial actions (release, reject, reverse): require revItem OR update tvItem cleanly
    const isRelease = action === 'approve_traffic' || action === 'release_earnings';
    const isReject = action === 'reject_traffic' || action === 'confirm_fraud';
    const isReverse = action === 'reverse_earnings';

    if (revItem) {
      let pgOutcome: any = null;
      if (hasDatabaseUrl()) {
        pgOutcome = await txResolveRevenueValidation({
          revenueId: revItem.id,
          action: isRelease ? 'release' : isReverse ? 'reverse' : 'reject',
          actorId: actor.uid,
          actorRole: actor.actorRole,
          reason,
        });
      } else {
        const pubUid = String(revItem.publisherId || '');
        const advUid = String(revItem.advertiserId || '');
        const pubUser = pubUid ? platformStore.users?.[pubUid] : undefined;
        const advUser = advUid ? platformStore.users?.[advUid] : undefined;
        const pubAmt = round6(Number(revItem.publisherAmountUsd || 0));
        const grossAdv = round6(Number(revItem.grossAdvertiserUsd || 0));

        if (isRelease) {
          if (revItem.status !== 'pending_validation' && revItem.status !== 'under_review') {
            return res.status(400).json({ error: `Status pendapatan saat ini (${revItem.status}) tidak dapat dirilis.` });
          }
          if (pubUser && pubAmt > 0) {
            pubUser.escrowBalance = round6(Math.max(0, Number(pubUser.escrowBalance || 0) - pubAmt));
            pubUser.availableBalance = round6(Number(pubUser.availableBalance || 0) + pubAmt);
            pubUser.totalEarnings = round6(Number(pubUser.totalEarnings || 0) + pubAmt);
            pubUser.updatedAt = now;
            platformStore.walletTransactions.unshift({
              id: `tx_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
              userId: pubUid,
              roleContext: 'publisher',
              type: 'publisher_earning',
              amountUsd: pubAmt,
              platformFeeUsd: 0,
              balanceAfterUsd: pubUser.availableBalance,
              referenceId: revItem.id,
              description: `Rilis Escrow Anti-Fraud (${reason})`,
              status: 'completed',
              createdAt: now,
            });
          }
          if (advUser && grossAdv > 0 && Number(advUser.advertiserBalance || 0) >= grossAdv) {
            advUser.advertiserBalance = round6(Number(advUser.advertiserBalance || 0) - grossAdv);
            advUser.updatedAt = now;
            platformStore.walletTransactions.unshift({
              id: `tx_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
              userId: advUid,
              roleContext: 'advertiser',
              type: 'ad_spend',
              amountUsd: -grossAdv,
              platformFeeUsd: 0,
              balanceAfterUsd: advUser.advertiserBalance,
              referenceId: revItem.campaignId || revItem.id,
              description: `Validasi trafik lulus review (${reason})`,
              status: 'completed',
              createdAt: now,
            });
          }
          revItem.status = 'validated';
          revItem.releasedAt = now;
          if (pubUid && platformStore.publisherTrafficQuality[pubUid]) {
            const pq = platformStore.publisherTrafficQuality[pubUid];
            pq.pendingRevenueUsd = round6(Math.max(0, Number(pq.pendingRevenueUsd || 0) - pubAmt));
            pq.validatedRevenueUsd = round6(Number(pq.validatedRevenueUsd || 0) + pubAmt);
          }
        } else if (isReject) {
          if (revItem.status !== 'pending_validation' && revItem.status !== 'under_review') {
            return res.status(400).json({ error: `Status pendapatan saat ini (${revItem.status}) tidak dapat ditolak.` });
          }
          if (pubUser && pubAmt > 0) {
            pubUser.escrowBalance = round6(Math.max(0, Number(pubUser.escrowBalance || 0) - pubAmt));
            pubUser.updatedAt = now;
          }
          revItem.status = 'rejected';
          if (pubUid && platformStore.publisherTrafficQuality[pubUid]) {
            const pq = platformStore.publisherTrafficQuality[pubUid];
            pq.pendingRevenueUsd = round6(Math.max(0, Number(pq.pendingRevenueUsd || 0) - pubAmt));
            pq.rejectedRevenueUsd = round6(Number(pq.rejectedRevenueUsd || 0) + pubAmt);
          }
          if (revItem.campaignId && platformStore.campaignTrafficQuality[revItem.campaignId] && grossAdv > 0) {
            const cq = platformStore.campaignTrafficQuality[revItem.campaignId];
            cq.protectedSavingsUsd = round6(Number(cq.protectedSavingsUsd || 0) + grossAdv);
          }
        } else if (isReverse) {
          if (revItem.status !== 'validated') {
            return res.status(400).json({ error: 'Hanya pendapatan berstatus validated yang dapat dibatalkan (reversed).' });
          }
          if (pubUser && pubAmt > 0) {
            const deduct = Math.min(Number(pubUser.availableBalance || 0), pubAmt);
            pubUser.availableBalance = round6(Number(pubUser.availableBalance || 0) - deduct);
            pubUser.totalEarnings = round6(Math.max(0, Number(pubUser.totalEarnings || 0) - deduct));
            pubUser.updatedAt = now;
          }
          if (advUser && grossAdv > 0) {
            advUser.advertiserBalance = round6(Number(advUser.advertiserBalance || 0) + grossAdv);
            advUser.updatedAt = now;
            platformStore.walletTransactions.unshift({
              id: `tx_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
              userId: advUid,
              roleContext: 'advertiser',
              type: 'refund',
              amountUsd: grossAdv,
              platformFeeUsd: 0,
              balanceAfterUsd: advUser.advertiserBalance,
              referenceId: revItem.campaignId || revItem.id,
              description: `Penyesuaian/Refund Anti-Fraud (${reason})`,
              status: 'completed',
              createdAt: now,
            });
          }
          revItem.status = 'reversed';
          if (revItem.campaignId && platformStore.campaignTrafficQuality[revItem.campaignId] && grossAdv > 0) {
            const cq = platformStore.campaignTrafficQuality[revItem.campaignId];
            cq.adjustedRefundUsd = round6(Number(cq.adjustedRefundUsd || 0) + grossAdv);
          }
        }
        revItem.reason = reason;
        revItem.reviewedBy = actor.email;
        revItem.updatedAt = now;
      }

      if (pgOutcome) {
        if (pgOutcome.pubUser?.uid) platformStore.users[pgOutcome.pubUser.uid] = { ...(platformStore.users[pgOutcome.pubUser.uid] || {}), ...pgOutcome.pubUser };
        if (pgOutcome.advUser?.uid) platformStore.users[pgOutcome.advUser.uid] = { ...(platformStore.users[pgOutcome.advUser.uid] || {}), ...pgOutcome.advUser };
        if (pgOutcome.revValidation) Object.assign(revItem, pgOutcome.revValidation);
      }

      if (tvItem) {
        tvItem.validationStatus = isRelease ? 'validated' : isReverse ? 'reversed' : 'rejected';
      }

      // Close matching fraudEvents if present
      for (const fe of platformStore.fraudEvents || []) {
        if (fe.validationId === revItem.validationId || fe.validationId === validationId) {
          fe.reviewStatus = isRelease ? 'dismissed' : 'confirmed_fraud';
        }
      }

      dispatchAntiFraudNotification({
        triggerType: isRelease ? 'revenue_released' : 'fraud_confirmed',
        platformStore,
        publisherId: revItem.publisherId || undefined,
        advertiserId: isRelease ? undefined : revItem.advertiserId || undefined,
        campaignId: revItem.campaignId || undefined,
        adUnitId: revItem.adUnitId || undefined,
        amountUsd: isRelease ? Number(revItem.publisherAmountUsd || 0) : Number(revItem.grossAdvertiserUsd || revItem.publisherAmountUsd || 0),
        reason,
        pgUpsertNotification: pgDb.pgUpsertNotification,
        broadcastRealtime,
      });
    } else if (tvItem) {
      tvItem.validationStatus = isRelease ? 'validated' : isReverse ? 'reversed' : 'rejected';
      for (const fe of platformStore.fraudEvents || []) {
        if (fe.validationId === tvItem.id) {
          fe.reviewStatus = isRelease ? 'dismissed' : 'confirmed_fraud';
        }
      }
    } else {
      return res.status(404).json({ error: 'Record validasi trafik/pendapatan tidak ditemukan.' });
    }

    const audit = recordFraudAuditLog({
      actorId: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.actorRole,
      action,
      targetType: revItem ? 'revenue_validation' : 'traffic_validation',
      targetId: revItem?.id || tvItem?.id || validationId,
      reason,
      afterState: { status: revItem?.status || tvItem?.validationStatus },
    });

    (saveStoreNow || scheduleSaveStore)();
    return res.json({ ok: true, action, revenueValidation: revItem, trafficValidation: tvItem, auditLog: audit });
  });

  app.get('/api/admin/anti-fraud/blacklist', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);
    return res.json({
      items: platformStore.fraudBlacklist || [],
      legacyIps: Object.values(platformStore.blacklistedIps || {}),
    });
  });

  app.post('/api/admin/anti-fraud/blacklist', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);

    const body = req.body || {};
    const entryType = (['ip_hash', 'session', 'source_domain', 'rule'].includes(body.entryType)
      ? body.entryType
      : 'ip_hash') as FraudBlacklistEntry['entryType'];
    const rawValue = sanitizeTelemetryText(body.value || '', 240);
    const reason = sanitizeTelemetryText(body.reason || '', 400);
    const severity = (['low', 'medium', 'high', 'critical'].includes(body.severity) ? body.severity : 'high') as FraudBlacklistEntry['severity'];
    const rulePattern = sanitizeTelemetryText(body.rulePattern || (entryType === 'rule' ? rawValue : ''), 240);
    const expiresAt = body.expiresAt ? new Date(String(body.expiresAt)).toISOString() : null;

    if (!rawValue || reason.length < 4) {
      return res.status(400).json({ error: 'Nilai target dan alasan minimal 4 karakter wajib diisi.' });
    }

    // Automatically convert raw IPv4/IPv6 to salted pseudonymous hash so raw IP is never exposed in blacklist tables
    let storedValue = rawValue;
    if (entryType === 'ip_hash' && (/^\d+\.\d+\.\d+\.\d+$/.test(rawValue) || rawValue.includes(':'))) {
      storedValue = hashPseudonym(rawValue, 'ip');
    }

    const now = new Date().toISOString();
    const item: FraudBlacklistEntry = {
      id: `fbl_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      entryType,
      value: storedValue,
      normalizedValue: storedValue.toLowerCase(),
      reason,
      severity,
      rulePattern: rulePattern || undefined,
      active: true,
      expiresAt,
      createdBy: actor.email,
      createdAt: now,
      updatedAt: now,
    };

    platformStore.fraudBlacklist.unshift(item);
    if (hasDatabaseUrl()) {
      void pgDb
        .query(
          `INSERT INTO fraud_blacklist (
            id, entry_type, value, normalized_value, reason, severity, rule_pattern, active, expires_at, created_by, created_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8,$9,$10,$10)`,
          [item.id, item.entryType, item.value, item.normalizedValue, item.reason, item.severity, item.rulePattern || '', item.expiresAt, item.createdBy, now]
        )
        .catch(() => {});
    }

    recordFraudAuditLog({
      actorId: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.actorRole,
      action: 'blacklist_add',
      targetType: entryType,
      targetId: item.id,
      reason,
      afterState: { value: storedValue, severity },
    });

    dispatchAntiFraudNotification({
      triggerType: 'blacklist_updated',
      platformStore,
      reason: `Ditambahkan ${entryType}: ${storedValue} (${reason})`,
      pgUpsertNotification: pgDb.pgUpsertNotification,
      broadcastRealtime,
    });

    (saveStoreNow || scheduleSaveStore)();
    return res.json({ ok: true, item });
  });

  app.delete('/api/admin/anti-fraud/blacklist/:id', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);

    const id = String(req.params.id || '');
    const reason = sanitizeTelemetryText(req.body?.reason || req.query.reason || 'Dihapus oleh administrator', 400);
    const list = platformStore.fraudBlacklist as FraudBlacklistEntry[];
    const idx = list.findIndex((b) => b.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Entri blacklist tidak ditemukan.' });
    const [removed] = list.splice(idx, 1);

    if (hasDatabaseUrl()) {
      void pgDb.query('DELETE FROM fraud_blacklist WHERE id = $1', [id]).catch(() => {});
    }

    recordFraudAuditLog({
      actorId: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.actorRole,
      action: 'blacklist_remove',
      targetType: removed.entryType,
      targetId: id,
      reason,
      beforeState: { value: removed.value },
    });

    dispatchAntiFraudNotification({
      triggerType: 'blacklist_updated',
      platformStore,
      reason: `Dihapus ${removed.entryType}: ${removed.value}`,
      pgUpsertNotification: pgDb.pgUpsertNotification,
      broadcastRealtime,
    });

    (saveStoreNow || scheduleSaveStore)();
    return res.json({ ok: true, id });
  });

  app.get('/api/admin/anti-fraud/rules', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);
    const rules = Object.values(platformStore.fraudRules || {}) as FraudRuleConfig[];
    rules.sort((a, b) => Number(a.priority || 100) - Number(b.priority || 100));
    return res.json({ items: rules, defaultsCount: DEFAULT_FRAUD_RULES.length });
  });

  app.put('/api/admin/anti-fraud/rules/:ruleKey', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);

    const ruleKey = String(req.params.ruleKey || '');
    const existing = platformStore.fraudRules?.[ruleKey] as FraudRuleConfig | undefined;
    if (!existing) return res.status(404).json({ error: 'Aturan fraud tidak ditemukan.' });

    const body = req.body || {};
    const now = new Date().toISOString();
    const updated: FraudRuleConfig = {
      ...existing,
      enabled: body.enabled !== undefined ? Boolean(body.enabled) : existing.enabled,
      weight: body.weight !== undefined ? Math.max(0, Math.min(100, Number(body.weight))) : existing.weight,
      threshold: body.threshold !== undefined ? Math.max(0, Number(body.threshold)) : existing.threshold,
      rateLimitWindowSec:
        body.rateLimitWindowSec !== undefined ? Math.max(5, Math.min(86400, Number(body.rateLimitWindowSec))) : existing.rateLimitWindowSec,
      rateLimitMax: body.rateLimitMax !== undefined ? Math.max(1, Math.min(10000, Number(body.rateLimitMax))) : existing.rateLimitMax,
      sensitivity: ['low', 'balanced', 'strict'].includes(body.sensitivity) ? body.sensitivity : existing.sensitivity,
      priority: body.priority !== undefined ? Math.max(1, Math.min(999, Number(body.priority))) : existing.priority,
      actionOnMatch: ['score', 'hold', 'fallback', 'reject'].includes(body.actionOnMatch) ? body.actionOnMatch : existing.actionOnMatch,
      updatedBy: actor.email,
      updatedAt: now,
    };

    platformStore.fraudRules[ruleKey] = updated;
    if (hasDatabaseUrl()) {
      void pgDb
        .query(
          `INSERT INTO fraud_rules (
            id, rule_key, name, category, description, enabled, weight, threshold, rate_limit_window_sec,
            rate_limit_max, sensitivity, priority, action_on_match, updated_by, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
          ON CONFLICT (rule_key) DO UPDATE SET
            enabled = EXCLUDED.enabled,
            weight = EXCLUDED.weight,
            threshold = EXCLUDED.threshold,
            rate_limit_window_sec = EXCLUDED.rate_limit_window_sec,
            rate_limit_max = EXCLUDED.rate_limit_max,
            sensitivity = EXCLUDED.sensitivity,
            priority = EXCLUDED.priority,
            action_on_match = EXCLUDED.action_on_match,
            updated_by = EXCLUDED.updated_by,
            updated_at = EXCLUDED.updated_at`,
          [
            updated.id, updated.ruleKey, updated.name, updated.category, updated.description, updated.enabled,
            updated.weight, updated.threshold, updated.rateLimitWindowSec, updated.rateLimitMax,
            updated.sensitivity, updated.priority, updated.actionOnMatch, updated.updatedBy || actor.email, now,
          ]
        )
        .catch(() => {});
    }

    recordFraudAuditLog({
      actorId: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.actorRole,
      action: 'update_fraud_rule',
      targetType: 'fraud_rule',
      targetId: ruleKey,
      reason: sanitizeTelemetryText(body.reason || `Update rule ${ruleKey}`, 300),
      beforeState: { weight: existing.weight, enabled: existing.enabled, sensitivity: existing.sensitivity },
      afterState: { weight: updated.weight, enabled: updated.enabled, sensitivity: updated.sensitivity },
    });

    (saveStoreNow || scheduleSaveStore)();
    return res.json({ ok: true, rule: updated });
  });

  app.get('/api/admin/anti-fraud/audit-logs', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);
    const limit = Math.max(10, Math.min(300, Number(req.query.limit || 150)));
    return res.json({ items: (platformStore.fraudAuditLogs || []).slice(0, limit) });
  });

  app.post('/api/admin/anti-fraud/retention/prune', async (req: Request, res: Response) => {
    const actor = await resolveAdminActor(req);
    if (!actor?.authorized) return res.status(403).json({ error: 'Akses khusus Administrator diperlukan.' });
    ensureAntiFraudStoreState(platformStore);
    const memRemoved = pruneExpiredAntiFraudStoreRecords(platformStore);
    const pgRes = hasDatabaseUrl() ? await pgPruneExpiredAntiFraudLogs() : { deletedCount: 0 };
    recordFraudAuditLog({
      actorId: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.actorRole,
      action: 'retention_prune_90d',
      targetType: 'retention',
      targetId: 'anti_fraud_logs',
      reason: 'Pembersihan otomatis log trafik > 90 hari',
      afterState: { memRemoved, pgRemoved: pgRes.deletedCount },
    });
    (saveStoreNow || scheduleSaveStore)();
    return res.json({ ok: true, memRemoved, pgRemoved: pgRes.deletedCount });
  });

  // =========================================================================
  // PUBLISHER ENDPOINT (/api/publisher/traffic-quality) - Strict UID Scope
  // =========================================================================
  app.get('/api/publisher/traffic-quality', async (req: Request, res: Response) => {
    const authUser = await resolveFirebaseUid(req, res);
    if (!authUser) return;
    const uid = authUser.uid;
    ensureAntiFraudStoreState(platformStore);

    const resolveSource = (item: any): 'shortlink' | 'website' => {
      const raw = String(item?.monetizationSource || item?.sourceType || '').trim().toLowerCase();
      if (raw === 'shortlink' || raw === 'short_link' || raw === 'direct_link' || raw === 'link_click') return 'shortlink';
      if (item?.linkId || item?.linkType) return 'shortlink';
      return 'website';
    };
    const penaltyOf = (al: any): number => {
      const stored = Number(al?.penaltyWeight);
      if (Number.isFinite(stored) && stored > 0) return Math.max(1, Math.min(40, Math.round(stored)));
      const sev = String(al?.severity || 'medium').toLowerCase();
      if (sev === 'critical') return 20;
      if (sev === 'high') return 15;
      if (sev === 'low') return 5;
      return 10;
    };

    const userDoc = platformStore.users?.[uid] || {};
    const pq = platformStore.publisherTrafficQuality?.[uid] || null;
    let pubValidations = (platformStore.trafficValidations || []).filter((v: any) => String(v.publisherId || '') === uid);
    let pubImps = (platformStore.impressionValidations || []).filter((v: any) => String(v.publisherId || '') === uid);
    let pubClks = (platformStore.clickValidations || []).filter((v: any) => String(v.publisherId || '') === uid);
    let pubRevs = (platformStore.revenueValidations || []).filter((v: any) => String(v.publisherId || '') === uid);
    let pubAlerts = (platformStore.fraudAlerts || []).filter((a: any) => String(a.targetUserId || '') === uid);
    let pubAppeals = (platformStore.trafficAppeals || []).filter((a: any) => String(a.userId || '') === uid);
    const pubUnits = Object.values(platformStore.publisherAdUnits || {}).filter((u: any) => String(u.userId || '') === uid) as any[];

    let dbUserRow: any = null;
    let dbPtqRow: any = null;
    if ((hasDatabaseUrl() || pgDb?.isTransactionalTestHarness) && typeof pgDb?.query === 'function') {
      try {
        const [uRes, ptqRes, tvRes, ivRes, cvRes, rvRes, faRes, taRes] = await Promise.all([
          pgDb.query(`SELECT available_balance, escrow_balance FROM users WHERE uid = $1 LIMIT 1`, [uid]),
          pgDb.query(`SELECT * FROM publisher_traffic_quality WHERE publisher_id = $1 LIMIT 1`, [uid]),
          pgDb.query(`SELECT * FROM traffic_validations WHERE publisher_id = $1 ORDER BY created_at DESC LIMIT 200`, [uid]),
          pgDb.query(`SELECT status FROM impression_validations WHERE publisher_id = $1 LIMIT 500`, [uid]),
          pgDb.query(`SELECT status FROM click_validations WHERE publisher_id = $1 LIMIT 500`, [uid]),
          pgDb.query(
            `SELECT id, source_type, ad_unit_id, link_id, publisher_amount_usd, risk_score, status, reason, created_at, released_at
             FROM revenue_validations WHERE publisher_id = $1 ORDER BY created_at DESC LIMIT 200`,
            [uid]
          ),
          pgDb.query(
            `SELECT id, severity, status, monetization_source, revenue_validation_id, held_amount_usd, data, created_at
             FROM fraud_alerts WHERE target_user_id = $1 ORDER BY created_at DESC LIMIT 300`,
            [uid]
          ),
          pgDb.query(
            `SELECT id, status, fraud_alert_id, monetization_source, refunded_usd, score_before, score_after, score_delta, data, created_at, updated_at
             FROM traffic_appeals WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
            [uid]
          ),
        ]);
        dbUserRow = uRes.rows[0] || null;
        dbPtqRow = ptqRes.rows[0] || null;
        if (tvRes.rows.length > 0) {
          pubValidations = tvRes.rows.map((r: any) => ({
            id: String(r.id),
            eventScope: r.event_scope,
            trafficSource: r.traffic_source,
            adUnitId: r.ad_unit_id || '',
            linkId: r.link_id || '',
            referrerDomain: r.referrer_domain || 'direct',
            country: r.country || 'ID',
            device: r.device || 'desktop',
            riskScore: Number(r.risk_score || 0),
            riskCategory: r.risk_category || 'valid',
            validationStatus: r.validation_status || 'validated',
            detectionReasons: Array.isArray(r.detection_reasons) ? r.detection_reasons : [],
            createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
          }));
        }
        if (ivRes.rows.length > 0) pubImps = ivRes.rows;
        if (cvRes.rows.length > 0) pubClks = cvRes.rows;
        if (rvRes.rows.length > 0) {
          pubRevs = rvRes.rows.map((r: any) => ({
            id: String(r.id),
            sourceType: r.source_type,
            adUnitId: r.ad_unit_id || '',
            linkId: r.link_id || '',
            publisherAmountUsd: Number(r.publisher_amount_usd || 0),
            riskScore: Number(r.risk_score || 0),
            status: r.status || 'pending_validation',
            reason: r.reason || 'valid_traffic',
            createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
            releasedAt: r.released_at ? new Date(r.released_at).toISOString() : null,
          }));
        }
        pubAlerts = faRes.rows.map((r: any) => ({
          ...(r.data && typeof r.data === 'object' ? r.data : {}),
          id: String(r.id),
          severity: String(r.severity || r.data?.severity || 'medium'),
          status: String(r.status || r.data?.status || 'open'),
          monetizationSource: r.monetization_source || r.data?.monetizationSource || 'website',
          heldAmountUsd: Number(r.held_amount_usd ?? r.data?.heldAmountUsd ?? 0),
        }));
        pubAppeals = taRes.rows.map((r: any) => ({
          ...(r.data && typeof r.data === 'object' ? r.data : {}),
          id: String(r.id),
          status: String(r.status || r.data?.status || 'pending'),
          monetizationSource: r.monetization_source || r.data?.monetizationSource || 'website',
          refundedUsd: Number(r.refunded_usd ?? r.data?.refundedUsd ?? 0),
          scoreBefore: r.score_before !== null && r.score_before !== undefined ? Number(r.score_before) : r.data?.scoreBefore,
          scoreAfter: r.score_after !== null && r.score_after !== undefined ? Number(r.score_after) : r.data?.scoreAfter,
          scoreDelta: Number(r.score_delta ?? r.data?.scoreDelta ?? 0),
        }));
      } catch {
        // Fallback cleanly to in-memory snapshots on transient read error
      }
    }

    const throttledUnits = pubUnits
      .map((u) => ({ unitId: u.id, unitName: u.name, ...isUnitTemporarilyThrottled(u.id) }))
      .filter((x) => x.throttled);

    const totalVisitors = Math.max(Number(dbPtqRow?.total_events ?? pq?.totalEvents ?? 0), pubValidations.length);
    const validTraffic = Math.max(Number(dbPtqRow?.valid_events ?? pq?.validEvents ?? 0), pubValidations.filter((v: any) => v.riskCategory === 'valid').length);
    const suspiciousTraffic = Math.max(Number(dbPtqRow?.suspicious_events ?? pq?.suspiciousEvents ?? 0), pubValidations.filter((v: any) => v.riskCategory === 'suspicious').length);
    const invalidTraffic = Math.max(Number(dbPtqRow?.invalid_events ?? pq?.invalidEvents ?? 0), pubValidations.filter((v: any) => v.riskCategory === 'high_risk').length);

    const validImpressions = Math.max(Number(dbPtqRow?.valid_impressions ?? pq?.validImpressions ?? 0), pubImps.filter((i: any) => i.status === 'validated').length);
    const invalidImpressions = Math.max(Number(dbPtqRow?.invalid_impressions ?? pq?.invalidImpressions ?? 0), pubImps.filter((i: any) => i.status === 'rejected').length);
    const validClicks = Math.max(Number(dbPtqRow?.valid_clicks ?? pq?.validClicks ?? 0), pubClks.filter((c: any) => c.status === 'validated').length);
    const invalidClicks = Math.max(Number(dbPtqRow?.invalid_clicks ?? pq?.invalidClicks ?? 0), pubClks.filter((c: any) => c.status === 'rejected').length);

    let shortlinkPenalty = 0;
    let websitePenalty = 0;
    let restoredPoints = 0;
    for (const al of pubAlerts) {
      const st = String(al.status || 'open').toLowerCase();
      const baseW = penaltyOf(al);
      const isFullyCleared = Boolean(al.scoreRestored) || st === 'approved' || st === 'resolved';
      const remRaw = Number(al.remainingPenaltyWeight);
      const remW = isFullyCleared
        ? 0
        : Number.isFinite(remRaw) && remRaw >= 0
          ? Math.max(0, Math.min(baseW, Math.round(remRaw)))
          : baseW;
      restoredPoints += Math.max(0, baseW - remW);
      if (remW > 0) {
        if (resolveSource(al) === 'shortlink') shortlinkPenalty += remW;
        else websitePenalty += remW;
      }
    }
    const shortlinkScore = Math.max(0, Math.min(100, 100 - shortlinkPenalty));
    const websiteScore = Math.max(0, Math.min(100, 100 - websitePenalty));
    const combinedScore = Math.max(0, Math.min(100, 100 - (shortlinkPenalty + websitePenalty)));

    const pendingFromRev = pubRevs
      .filter((r: any) => r.status === 'pending_validation' || r.status === 'under_review')
      .reduce((s: number, r: any) => s + Number(r.publisherAmountUsd || 0), 0);
    const dbEscrow = Number(dbUserRow?.escrow_balance ?? userDoc.escrowBalance ?? 0);
    const availableBalanceUsd = Number(Number(dbUserRow?.available_balance ?? userDoc.availableBalance ?? 0).toFixed(6));
    const escrowPendingUsd = Number(Math.max(dbEscrow, pendingFromRev).toFixed(6));
    const validatedRevenueUsd = Number(
      Math.max(
        Number(dbPtqRow?.validated_revenue_usd ?? pq?.validatedRevenueUsd ?? 0),
        pubRevs.filter((r: any) => r.status === 'validated').reduce((s: number, r: any) => s + Number(r.publisherAmountUsd || 0), 0)
      ).toFixed(6)
    );
    const rejectedRevenueUsd = Number(
      Math.max(
        Number(dbPtqRow?.rejected_revenue_usd ?? pq?.rejectedRevenueUsd ?? 0),
        pubRevs.filter((r: any) => r.status === 'rejected' || r.status === 'reversed').reduce((s: number, r: any) => s + Number(r.publisherAmountUsd || 0), 0)
      ).toFixed(6)
    );

    const sourceMap = new Map<string, { source: string; monetizationSource: 'shortlink' | 'website'; domain: string; total: number; valid: number; suspicious: number; invalid: number }>();
    const reasonMap = new Map<string, { reasonCode: string; label: string; count: number }>();
    for (const v of pubValidations) {
      const dom = String(v.referrerDomain || 'direct');
      const srcType = String(v.trafficSource || 'ad_unit');
      const mSource: 'shortlink' | 'website' = srcType === 'short_link' || srcType === 'direct_link' ? 'shortlink' : 'website';
      const srcKey = `${srcType}:${dom}`;
      const sRow = sourceMap.get(srcKey) || { source: srcType, monetizationSource: mSource, domain: dom, total: 0, valid: 0, suspicious: 0, invalid: 0 };
      sRow.total += 1;
      if (v.riskCategory === 'valid') sRow.valid += 1;
      else if (v.riskCategory === 'suspicious') sRow.suspicious += 1;
      else sRow.invalid += 1;
      sourceMap.set(srcKey, sRow);

      for (const rk of Array.isArray(v.detectionReasons) ? v.detectionReasons : []) {
        const cur = reasonMap.get(rk) || { reasonCode: rk, label: humanReason(rk), count: 0 };
        cur.count += 1;
        reasonMap.set(rk, cur);
      }
    }

    const dbRecoveryHistory = Array.isArray(dbPtqRow?.recovery_history_json) ? dbPtqRow.recovery_history_json : [];
    const recoveryHistory =
      dbRecoveryHistory.length > 0
        ? dbRecoveryHistory
        : pubAppeals
            .filter((ap: any) => ap.status === 'approved' && (Number(ap.scoreDelta || 0) > 0 || Number(ap.refundedUsd || 0) > 0))
            .map((ap: any) => ({
              appealId: ap.id,
              fraudAlertId: ap.fraudAlertId || '',
              monetizationSource: resolveSource(ap),
              scoreBefore: ap.scoreBefore ?? combinedScore,
              scoreAfter: ap.scoreAfter ?? combinedScore,
              scoreDelta: Number(ap.scoreDelta || 0),
              refundedUsd: Number(ap.refundedUsd || 0),
              reason: ap.adminNote || 'Banding disetujui Admin.',
              reviewedBy: ap.reviewedBy || 'Admin',
              at: ap.reviewedAt || ap.updatedAt,
            }));

    const sanitizedHistory = pubValidations.slice(0, 50).map((v: any) => ({
      id: v.id,
      eventScope: v.eventScope,
      trafficSource: v.trafficSource,
      adUnitId: v.adUnitId,
      linkId: v.linkId,
      country: v.country,
      device: v.device,
      riskScore: v.riskScore,
      riskCategory: v.riskCategory,
      validationStatus: v.validationStatus,
      reasonLabels: (Array.isArray(v.detectionReasons) ? v.detectionReasons : []).map((rk: string) => humanReason(rk)),
      createdAt: v.createdAt,
    }));

    const ratioScorePct = totalVisitors > 0 ? Number(((validTraffic / totalVisitors) * 100).toFixed(2)) : 100;
    const effectiveCombinedScore = pubAlerts.length > 0 ? combinedScore : ratioScorePct;

    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      summary: {
        totalVisitors,
        validTraffic,
        suspiciousTraffic,
        invalidTraffic,
        qualityScorePct: effectiveCombinedScore,
        combinedScore,
        shortlinkScore,
        websiteScore,
        restoredPoints: Math.max(Number(dbPtqRow?.restored_points || 0), restoredPoints),
        validImpressions,
        invalidImpressions,
        validClicks,
        invalidClicks,
        throttledUnitsCount: throttledUnits.length,
        throttledUnits,
      },
      earnings: {
        availableBalanceUsd,
        escrowPendingUsd,
        validatedRevenueUsd,
        rejectedRevenueUsd,
      },
      trafficSources: Array.from(sourceMap.values()).sort((a, b) => b.total - a.total).slice(0, 20),
      reasonBreakdown: Array.from(reasonMap.values()).sort((a, b) => b.count - a.count),
      recoveryHistory,
      revenueHistory: pubRevs.slice(0, 40).map((r: any) => ({
        id: r.id,
        sourceType: r.sourceType,
        monetizationSource: resolveSource(r),
        adUnitId: r.adUnitId,
        linkId: r.linkId,
        amountUsd: Number(r.publisherAmountUsd || 0),
        riskScore: r.riskScore,
        status: r.status,
        reasonLabel: humanReason(String(r.reason || 'valid_traffic')),
        createdAt: r.createdAt,
        releasedAt: r.releasedAt || null,
      })),
      history: sanitizedHistory,
    });
  });

  // =========================================================================
  // ADVERTISER ENDPOINT (/api/advertiser/traffic-quality) - Strict UID Scope
  // =========================================================================
  app.get('/api/advertiser/traffic-quality', async (req: Request, res: Response) => {
    const authUser = await resolveFirebaseUid(req, res);
    if (!authUser) return;
    const uid = authUser.uid;
    ensureAntiFraudStoreState(platformStore);

    const allCampaigns = Object.values(platformStore.campaigns || {}) as any[];
    const advCampaigns = allCampaigns.filter((c) => String(c.advertiserId || '') === uid);
    const cmpIds = new Set(advCampaigns.map((c) => String(c.id)));

    const advValidations = (platformStore.trafficValidations || []).filter(
      (v: any) => String(v.advertiserId || '') === uid || (v.campaignId && cmpIds.has(String(v.campaignId)))
    );
    const advImps = (platformStore.impressionValidations || []).filter(
      (v: any) => String(v.advertiserId || '') === uid || (v.campaignId && cmpIds.has(String(v.campaignId)))
    );
    const advClks = (platformStore.clickValidations || []).filter(
      (v: any) => String(v.advertiserId || '') === uid || (v.campaignId && cmpIds.has(String(v.campaignId)))
    );
    const cqMap = platformStore.campaignTrafficQuality || {};

    let protectedSavingsUsd = 0;
    let adjustedRefundUsd = 0;
    const campaignRows = advCampaigns.map((c) => {
      const cq = cqMap[c.id] || {};
      const validImps = Math.max(Number(c.impressions || 0), Number(cq.validImpressions || 0));
      const invalidImps = Math.max(Number(c.invalidImpressions || 0), Number(cq.invalidImpressions || 0));
      const validClks = Math.max(Number(c.validClicks || 0), Number(cq.validClicks || 0));
      const invalidClks = Math.max(Number(c.invalidClicks || 0), Number(cq.invalidClicks || 0));
      const totalEv = validImps + invalidImps + validClks + invalidClks;
      const qualityScorePct = totalEv > 0 ? Number((((validImps + validClks) / totalEv) * 100).toFixed(2)) : 100;
      const savings = Number(cq.protectedSavingsUsd || 0);
      const refund = Number(cq.adjustedRefundUsd || 0);
      protectedSavingsUsd += savings;
      adjustedRefundUsd += refund;
      return {
        campaignId: c.id,
        name: c.name || c.title || c.id,
        status: c.status,
        pricingModel: c.pricingModel,
        validImpressions: validImps,
        invalidImpressions: invalidImps,
        validClicks: validClks,
        invalidClicks: invalidClks,
        suspiciousEvents: Number(cq.suspiciousEvents || 0),
        qualityScorePct,
        protectedSavingsUsd: Number(savings.toFixed(6)),
        adjustedRefundUsd: Number(refund.toFixed(6)),
        spentBudgetUsd: Number(c.spentBudget || 0),
      };
    });

    const totalValidImps = campaignRows.reduce((s, r) => s + r.validImpressions, 0);
    const totalInvalidImps = campaignRows.reduce((s, r) => s + r.invalidImpressions, 0);
    const totalValidClks = campaignRows.reduce((s, r) => s + r.validClicks, 0);
    const totalInvalidClks = campaignRows.reduce((s, r) => s + r.invalidClicks, 0);
    const suspiciousEvents = advValidations.filter((v: any) => v.riskCategory === 'suspicious').length;
    const allBilling = totalValidImps + totalInvalidImps + totalValidClks + totalInvalidClks;

    const reasonMap = new Map<string, { reasonCode: string; label: string; blockedCount: number }>();
    for (const v of advValidations) {
      if (v.riskCategory === 'valid') continue;
      for (const rk of Array.isArray(v.detectionReasons) ? v.detectionReasons : []) {
        const cur = reasonMap.get(rk) || { reasonCode: rk, label: humanReason(rk), blockedCount: 0 };
        cur.blockedCount += 1;
        reasonMap.set(rk, cur);
      }
    }

    const sanitizedHistory = [...advImps, ...advClks]
      .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 50)
      .map((item: any) => ({
        id: item.id,
        campaignId: item.campaignId,
        type: item.clickScope ? 'click' : 'impression',
        riskScore: item.riskScore,
        status: item.status,
        reasonLabel: humanReason(String(item.fraudReason || 'valid_traffic')),
        billedUsd: Number(item.advertiserCostUsd || 0),
        createdAt: item.createdAt,
      }));

    return res.json({
      summary: {
        qualityScorePct: allBilling > 0 ? Number((((totalValidImps + totalValidClks) / allBilling) * 100).toFixed(2)) : 100,
        totalImpressions: totalValidImps + totalInvalidImps,
        validImpressions: totalValidImps,
        invalidImpressions: totalInvalidImps,
        totalClicks: totalValidClks + totalInvalidClks,
        validClicks: totalValidClks,
        invalidClicks: totalInvalidClks,
        suspiciousEvents,
        protectedSavingsUsd: Number(protectedSavingsUsd.toFixed(6)),
        adjustedRefundUsd: Number(adjustedRefundUsd.toFixed(6)),
        totalSpentUsd: Number(campaignRows.reduce((s, r) => s + r.spentBudgetUsd, 0).toFixed(6)),
      },
      campaigns: campaignRows,
      reasonBreakdown: Array.from(reasonMap.values()).sort((a, b) => b.blockedCount - a.blockedCount),
      history: sanitizedHistory,
    });
  });
}
