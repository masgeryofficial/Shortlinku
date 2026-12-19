/**
 * Shared, pure backend engine for Shortlinku Traffic Quality Score, Held Funds,
 * Appeal-to-Alert reconciliation, and Revenue Validation source-type matching.
 *
 * Used identically by:
 *   - GET  /api/publisher/fraud-appeals
 *   - GET  /api/publisher/traffic-quality
 *   - POST /api/admin/appeals/:appealId/review
 *   - POST /api/admin/appeals/reconcile-legacy
 *   - GET  /api/admin/network-overview
 */

export type MonetizationSource = 'shortlink' | 'website';

export function roundUsd6(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(6));
}

export function resolveMonetizationSource(item: any): MonetizationSource {
  const raw = String(item?.monetizationSource || item?.source || '')
    .trim()
    .toLowerCase();
  if (
    raw === 'shortlink' ||
    raw === 'short_link' ||
    raw === 'direct_link' ||
    raw === 'link_click'
  ) {
    return 'shortlink';
  }
  if (raw === 'website' || raw === 'ad_unit' || raw === 'ad_impression' || raw === 'ad_click') {
    return 'website';
  }
  const srcType = String(item?.sourceType || item?.source_type || '')
    .trim()
    .toLowerCase();
  if (
    srcType === 'link_click' ||
    srcType === 'short_link' ||
    srcType === 'shortlink' ||
    srcType === 'direct_link'
  ) {
    return 'shortlink';
  }
  if (item?.linkId || item?.linkType || item?.link_id) {
    return 'shortlink';
  }
  return 'website';
}

export function matchRevenueSourceTypes(source: MonetizationSource): string[] {
  return source === 'shortlink'
    ? ['link_click', 'short_link', 'shortlink', 'direct_link']
    : ['ad_impression', 'ad_click', 'website', 'ad_unit'];
}

export function getAlertBasePenaltyWeight(alert: any): number {
  const stored = Number(alert?.penaltyWeight ?? alert?.penalty_weight);
  if (Number.isFinite(stored) && stored > 0) {
    return Math.max(1, Math.min(40, Math.round(stored)));
  }
  const sev = String(alert?.severity || 'medium').toLowerCase();
  if (sev === 'critical') return 20;
  if (sev === 'high') return 15;
  if (sev === 'low') return 5;
  return 10;
}

/**
 * Finds the most recent and approved appeals matching a given fraud alert.
 * Supports matching by fraudAlertId OR fallback match by revenueValidationId
 * (for legacy appeals submitted without a direct fraudAlertId).
 */
export function findMatchingAppealsForAlert(rawAlert: any, appeals: any[]): any[] {
  const alertId = String(rawAlert?.id || '').trim();
  const alertRevId = String(rawAlert?.revenueValidationId || rawAlert?.revenue_validation_id || '').trim();

  return (Array.isArray(appeals) ? appeals : [])
    .filter((ap) => {
      if (!ap) return false;
      const apAlertId = String(ap.fraudAlertId || ap.fraud_alert_id || '').trim();
      if (alertId && apAlertId && apAlertId === alertId) return true;
      const apRevId = String(ap.revenueValidationId || ap.revenue_validation_id || '').trim();
      if (!apAlertId && alertRevId && apRevId && apRevId === alertRevId) return true;
      return false;
    })
    .sort(
      (a, b) =>
        new Date(b.reviewedAt || b.updatedAt || b.createdAt || 0).getTime() -
        new Date(a.reviewedAt || a.updatedAt || a.createdAt || 0).getTime()
    );
}

export function isAlertFullyApprovedByLegacyAppeal(
  rawAlert: any,
  matchingAppeals: any[]
): boolean {
  const st = String(rawAlert?.status || 'open').toLowerCase();
  if (Boolean(rawAlert?.scoreRestored) || st === 'approved' || st === 'resolved') {
    return true;
  }
  const approvedList = matchingAppeals.filter((ap) => String(ap?.status || '').toLowerCase() === 'approved');
  if (approvedList.length === 0) return false;

  // Respect explicit partial refund state: if the latest approved appeal or alert still
  // retains held funds (> $0.000001), do NOT falsely treat it as fully resolved.
  const latestApproved = approvedList[0];
  const latestAppealRemaining =
    latestApproved?.remainingHeldUsd !== undefined && latestApproved?.remainingHeldUsd !== null
      ? roundUsd6(latestApproved.remainingHeldUsd)
      : undefined;

  if (st === 'partially_approved') {
    const alertRem = roundUsd6(rawAlert?.remainingHeldUsd ?? rawAlert?.heldAmountUsd ?? 0);
    if (alertRem > 1e-6) return false;
    if (latestAppealRemaining !== undefined && latestAppealRemaining > 1e-6) return false;
    return true;
  }

  // Legacy approved appeal where fraud_alerts was never transitioned out of open/appealed/flagged/investigating
  if (latestAppealRemaining !== undefined && latestAppealRemaining > 1e-6) {
    return false;
  }
  return true;
}

export function getAlertRemainingPenaltyWeight(
  rawAlert: any,
  appeals: any[] = []
): number {
  const matching = appeals.length > 0 ? findMatchingAppealsForAlert(rawAlert, appeals) : [];
  if (isAlertFullyApprovedByLegacyAppeal(rawAlert, matching)) {
    return 0;
  }
  const baseWeight = getAlertBasePenaltyWeight(rawAlert);
  const rem = Number(rawAlert?.remainingPenaltyWeight);
  if (Number.isFinite(rem) && rem >= 0) {
    return Math.max(0, Math.min(baseWeight, Math.round(rem)));
  }
  return baseWeight;
}

/**
 * Produces a read-consistent alert object combining the stored fraud_alerts row
 * with any matching traffic_appeals rows (fixing legacy approved appeals whose
 * alert status, penalty weight, or remaining held funds were left stale).
 */
export function reconcileAlertReadView(rawAlert: any, appeals: any[] = []): any {
  const matching = findMatchingAppealsForAlert(rawAlert, appeals);
  const active =
    matching.find((ap) => String(ap?.status || '').toLowerCase() === 'pending') || matching[0];
  const approvedList = matching.filter((ap) => String(ap?.status || '').toLowerCase() === 'approved');
  const totalApprovedRefund = roundUsd6(
    approvedList.reduce((sum, ap) => sum + Number(ap.refundedUsd || 0), 0)
  );
  const rawRemaining = roundUsd6(rawAlert?.remainingHeldUsd ?? rawAlert?.heldAmountUsd ?? 0);
  const rawStatus = String(rawAlert?.status || 'open').toLowerCase();
  const fullyApprovedByAppeal = isAlertFullyApprovedByLegacyAppeal(rawAlert, matching);

  // If latest approved appeal explicitly reports remainingHeldUsd, honor it when alert row was stale
  const latestApproved = approvedList[0];
  let effectiveRemaining = rawRemaining;
  if (fullyApprovedByAppeal) {
    effectiveRemaining = 0;
  } else if (
    latestApproved &&
    (rawStatus === 'open' || rawStatus === 'appealed' || rawStatus === 'flagged' || rawStatus === 'investigating')
  ) {
    if (latestApproved.remainingHeldUsd !== undefined && latestApproved.remainingHeldUsd !== null) {
      effectiveRemaining = Math.min(rawRemaining, roundUsd6(latestApproved.remainingHeldUsd));
    }
  }

  const originalHeld = roundUsd6(
    rawAlert?.originalHeldAmountUsd ??
      Math.max(Number(rawAlert?.heldAmountUsd || 0), effectiveRemaining + totalApprovedRefund)
  );
  const refunded = roundUsd6(
    Math.max(Number(rawAlert?.refundedAmountUsd || 0), totalApprovedRefund)
  );
  const basePenalty = getAlertBasePenaltyWeight(rawAlert);
  const remainingPenalty = fullyApprovedByAppeal
    ? 0
    : getAlertRemainingPenaltyWeight(rawAlert, appeals);

  const effectiveStatus = fullyApprovedByAppeal
    ? rawStatus === 'resolved'
      ? 'resolved'
      : 'approved'
    : approvedList.length > 0 && effectiveRemaining > 1e-6 && (rawStatus === 'open' || rawStatus === 'appealed' || rawStatus === 'flagged')
    ? 'partially_approved'
    : rawStatus;

  return {
    ...rawAlert,
    monetizationSource: resolveMonetizationSource(rawAlert),
    revenueValidationId: String(rawAlert?.revenueValidationId || rawAlert?.revenue_validation_id || '') || undefined,
    status: effectiveStatus,
    heldAmountUsd: effectiveRemaining,
    originalHeldAmountUsd: originalHeld,
    refundedAmountUsd: refunded,
    remainingHeldUsd: effectiveRemaining,
    penaltyWeight: basePenalty,
    remainingPenaltyWeight: remainingPenalty,
    scoreRestored: Boolean(rawAlert?.scoreRestored) || fullyApprovedByAppeal || remainingPenalty === 0,
    reconciledFromAppeal:
      (fullyApprovedByAppeal && rawStatus !== 'approved' && rawStatus !== 'resolved') ||
      (effectiveRemaining < rawRemaining - 1e-9),
    ...(active
      ? {
          activeAppealId: active.id,
          activeAppealStatus: active.status,
        }
      : {}),
  };
}

export interface UnifiedTrafficScoreSummary {
  qualityScore: number;
  combinedScore: number;
  shortlinkScore: number;
  websiteScore: number;
  unresolvedPenalty: number;
  unresolvedShortlinkPenalty: number;
  unresolvedWebsitePenalty: number;
  restoredPointsTotal: number;
  shortlinkViolationsCount: number;
  websiteViolationsCount: number;
  lastApprovedDelta: number;
  scoreStatus: 'Pulih' | 'Meningkat' | 'Stabil' | 'Perlu Perhatian';
  trafficStatus: 'Aman' | 'Menunggu Peninjauan' | 'Perlu Perhatian';
  hasPendingAppeal: boolean;
  scoreSaturated: boolean;
  hasFreshHighRiskAlert: boolean;
}

function parseTimestampMs(val: unknown): number {
  if (!val) return 0;
  const ms = new Date(val as any).getTime();
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export function computeUnifiedTrafficScores(
  alerts: any[],
  appeals: any[] = []
): UnifiedTrafficScoreSummary {
  const safeAppeals = Array.isArray(appeals) ? appeals : [];
  const safeAlerts = Array.isArray(alerts) ? alerts : [];

  const approvedAppeals = safeAppeals.filter(
    (ap) => String(ap?.status || '').toLowerCase() === 'approved'
  );
  const sortedApproved = approvedAppeals
    .filter((ap) => Number(ap?.scoreDelta || 0) > 0)
    .sort(
      (a, b) =>
        parseTimestampMs(b.reviewedAt || b.updatedAt || b.createdAt) -
        parseTimestampMs(a.reviewedAt || a.updatedAt || a.createdAt)
    );

  const reconciledAlerts =
    safeAppeals.length > 0
      ? safeAlerts.map((rawAl) => reconcileAlertReadView(rawAl, safeAppeals))
      : safeAlerts;

  // Determine the latest approved recovery timestamp per source (shortlink | website).
  // Alerts created at/before this timestamp are treated as historical pre-recovery alerts;
  // alerts created strictly after are treated as fresh unappealed violations.
  const latestApprovedTsBySource: Record<MonetizationSource, number> = {
    shortlink: 0,
    website: 0,
  };
  const hasApprovedBySource: Record<MonetizationSource, boolean> = {
    shortlink: false,
    website: false,
  };

  for (const ap of approvedAppeals) {
    const src = resolveMonetizationSource(ap);
    hasApprovedBySource[src] = true;
    const ts = parseTimestampMs(ap.reviewedAt || ap.updatedAt || ap.createdAt);
    if (ts > latestApprovedTsBySource[src]) {
      latestApprovedTsBySource[src] = ts;
    }
  }

  let unresolvedShortlinkPenalty = 0;
  let unresolvedWebsitePenalty = 0;
  let restoredPointsTotal = 0;
  let shortlinkViolationsCount = 0;
  let websiteViolationsCount = 0;
  let hasPendingAlert = false;
  let hasHistoricalHighRiskOpen = false;
  let hasFreshHighRiskOpen = false;

  const sourceBuckets: Record<
    MonetizationSource,
    {
      historicalBasePenalty: number;
      historicalRemainingPenalty: number;
      restoredPoints: number;
      freshRemainingPenalty: number;
    }
  > = {
    shortlink: {
      historicalBasePenalty: 0,
      historicalRemainingPenalty: 0,
      restoredPoints: 0,
      freshRemainingPenalty: 0,
    },
    website: {
      historicalBasePenalty: 0,
      historicalRemainingPenalty: 0,
      restoredPoints: 0,
      freshRemainingPenalty: 0,
    },
  };

  // Pre-pass: gather alert-level approval timestamps so direct unit calls without appeals array
  // still properly classify historical vs fresh alerts.
  const preparedAlerts = reconciledAlerts.map((al) => {
    const st = String(al?.status || 'open').toLowerCase();
    const baseWeight = getAlertBasePenaltyWeight(al);
    const remainingWeight = getAlertRemainingPenaltyWeight(al, safeAppeals);
    const restoredWeight = Math.max(0, baseWeight - remainingWeight);
    const source = resolveMonetizationSource(al);

    if (
      restoredWeight > 0 ||
      Boolean(al?.scoreRestored) ||
      st === 'approved' ||
      st === 'resolved'
    ) {
      hasApprovedBySource[source] = true;
      const alertApprovalTs = Math.max(
        parseTimestampMs(al?.resolvedAt),
        parseTimestampMs(al?.updatedAt),
        parseTimestampMs(al?.createdAt)
      );
      if (alertApprovalTs > latestApprovedTsBySource[source]) {
        latestApprovedTsBySource[source] = alertApprovalTs;
      }
    }

    return { al, st, baseWeight, remainingWeight, restoredWeight, source };
  });

  for (const item of preparedAlerts) {
    const { al, st, baseWeight, remainingWeight, restoredWeight, source } = item;
    if (source === 'shortlink') shortlinkViolationsCount += 1;
    else websiteViolationsCount += 1;

    restoredPointsTotal += restoredWeight;
    const bucket = sourceBuckets[source];
    const alertCreatedTs = parseTimestampMs(al?.createdAt);
    const cutoffTs = latestApprovedTsBySource[source];
    const isFresh =
      hasApprovedBySource[source] &&
      cutoffTs > 0 &&
      alertCreatedTs > cutoffTs &&
      remainingWeight > 0;

    if (isFresh) {
      bucket.freshRemainingPenalty += remainingWeight;
    } else {
      bucket.historicalBasePenalty += baseWeight;
      bucket.historicalRemainingPenalty += remainingWeight;
      bucket.restoredPoints += restoredWeight;
    }

    if (remainingWeight > 0) {
      if (source === 'shortlink') unresolvedShortlinkPenalty += remainingWeight;
      else unresolvedWebsitePenalty += remainingWeight;

      if (st === 'appealed') hasPendingAlert = true;

      const isOpenHighRisk =
        (st === 'open' ||
          st === 'investigating' ||
          st === 'partially_approved' ||
          st === 'flagged') &&
        (al.severity === 'high' || al.severity === 'critical');

      if (isOpenHighRisk) {
        if (isFresh) hasFreshHighRiskOpen = true;
        else hasHistoricalHighRiskOpen = true;
      }
    }
  }

  const computeSourceScore = (source: MonetizationSource): number => {
    const b = sourceBuckets[source];
    if (!hasApprovedBySource[source]) {
      return Math.max(0, Math.min(100, 100 - b.historicalRemainingPenalty));
    }
    const preRecoveryPenaltyCap = Math.min(100, b.historicalBasePenalty);
    const baselineScore = Math.min(
      100,
      Math.max(0, 100 - preRecoveryPenaltyCap) + b.restoredPoints
    );
    return Math.max(0, Math.min(100, baselineScore - b.freshRemainingPenalty));
  };

  const unresolvedPenalty = unresolvedShortlinkPenalty + unresolvedWebsitePenalty;
  const shortlinkScore = computeSourceScore('shortlink');
  const websiteScore = computeSourceScore('website');
  const combinedScore = Math.max(
    0,
    Math.min(100, 100 - ((100 - shortlinkScore) + (100 - websiteScore)))
  );

  const hasPendingAppeal =
    hasPendingAlert ||
    safeAppeals.some((ap) => String(ap?.status || '').toLowerCase() === 'pending');
  const lastApprovedDelta =
    sortedApproved.length > 0 ? Number(sortedApproved[0].scoreDelta || 0) : 0;
  const hasAnyRecovered =
    lastApprovedDelta > 0 || restoredPointsTotal > 0 || approvedAppeals.length > 0;

  const scoreStatus: 'Pulih' | 'Meningkat' | 'Stabil' | 'Perlu Perhatian' =
    hasAnyRecovered && combinedScore === 100 && !hasFreshHighRiskOpen
      ? 'Pulih'
      : hasAnyRecovered && !hasFreshHighRiskOpen && combinedScore > 0
      ? 'Meningkat'
      : combinedScore >= 85
      ? 'Stabil'
      : 'Perlu Perhatian';

  const trafficStatus: 'Aman' | 'Menunggu Peninjauan' | 'Perlu Perhatian' =
    hasPendingAppeal
      ? 'Menunggu Peninjauan'
      : !hasFreshHighRiskOpen &&
        ((hasAnyRecovered && combinedScore > 0) ||
          (combinedScore >= 85 && !hasHistoricalHighRiskOpen))
      ? 'Aman'
      : 'Perlu Perhatian';

  return {
    qualityScore: combinedScore,
    combinedScore,
    shortlinkScore,
    websiteScore,
    unresolvedPenalty,
    unresolvedShortlinkPenalty,
    unresolvedWebsitePenalty,
    restoredPointsTotal,
    shortlinkViolationsCount,
    websiteViolationsCount,
    lastApprovedDelta,
    scoreStatus,
    trafficStatus,
    hasPendingAppeal,
    scoreSaturated: combinedScore === 0 && unresolvedPenalty > 100,
    hasFreshHighRiskAlert: hasFreshHighRiskOpen,
  };
}

/**
 * Computes consistent held funds across both Publisher pages.
 * Uses reconciled alerts (so already-approved alerts contribute 0) and reconciles
 * account escrow + pending revenue validations identically.
 */
export function computeUnifiedHeldFunds(params: {
  dbEscrowBalance: number;
  pendingRevSum: number;
  reconciledAlerts: any[];
}): {
  escrowBalanceUsd: number;
  pendingValidationUsd: number;
  alertsHeldUsd: number;
  totalHeldUsd: number;
} {
  const escrowBalanceUsd = roundUsd6(Math.max(0, Number(params.dbEscrowBalance || 0)));
  const pendingValidationUsd = roundUsd6(Math.max(0, Number(params.pendingRevSum || 0)));
  const alertsHeldUsd = roundUsd6(
    (Array.isArray(params.reconciledAlerts) ? params.reconciledAlerts : []).reduce(
      (sum, a) => sum + Math.max(0, Number(a?.remainingHeldUsd || 0)),
      0
    )
  );
  const totalHeldUsd = roundUsd6(Math.max(escrowBalanceUsd, pendingValidationUsd, alertsHeldUsd));
  return {
    escrowBalanceUsd,
    pendingValidationUsd,
    alertsHeldUsd,
    totalHeldUsd,
  };
}

export function buildScoreRecoveryHistoryFallback(
  appeals: any[],
  currentCombinedScore: number
): any[] {
  return (Array.isArray(appeals) ? appeals : [])
    .filter(
      (ap) =>
        String(ap?.status || '').toLowerCase() === 'approved' &&
        (Number(ap?.scoreDelta || 0) > 0 ||
          Number(ap?.refundedUsd || 0) > 0 ||
          Number(ap?.restoredPenaltyWeight || 0) > 0)
    )
    .map((ap) => ({
      appealId: ap.id,
      fraudAlertId: ap.fraudAlertId || '',
      monetizationSource: resolveMonetizationSource(ap),
      scoreBefore: ap.scoreBefore ?? currentCombinedScore,
      scoreAfter: ap.scoreAfter ?? currentCombinedScore,
      scoreDelta: Number(ap.scoreDelta || 0),
      shortlinkScoreBefore: ap.shortlinkScoreBefore,
      shortlinkScoreAfter: ap.shortlinkScoreAfter,
      websiteScoreBefore: ap.websiteScoreBefore,
      websiteScoreAfter: ap.websiteScoreAfter,
      refundedUsd: roundUsd6(ap.refundedUsd || 0),
      remainingHeldUsd: roundUsd6(ap.remainingHeldUsd || 0),
      reason: ap.adminNote || 'Banding trafik disetujui Admin.',
      reviewedBy: ap.reviewedBy || 'Admin',
      at: ap.reviewedAt || ap.updatedAt || ap.createdAt,
    }));
}
