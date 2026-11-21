import React from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { AdCampaign } from '../../types';

export interface DailyBudgetMetrics {
  dailyBudget: number;
  estimatedDailySpent: number;
  dailyPct: number;
  severity: 'healthy' | 'warning' | 'critical';
}

export function estimateDailyBudgetUsage(campaign: AdCampaign): DailyBudgetMetrics {
  const dailyBudget = Math.max(0, Number(campaign.dailyBudget || 0));
  const spentBudget = Math.max(0, Number(campaign.spentBudget || 0));

  if (dailyBudget <= 0) {
    return {
      dailyBudget: 0,
      estimatedDailySpent: 0,
      dailyPct: 0,
      severity: 'healthy',
    };
  }

  const startMs = Date.parse(campaign.startDate || campaign.createdAt || '');
  const daysElapsed = Number.isFinite(startMs)
    ? Math.max(1, Math.floor((Date.now() - startMs) / 86400000) + 1)
    : 1;

  // Deterministic estimate of today's daily pacing from total spend and campaign age
  const rawDailySpend =
    daysElapsed <= 1
      ? spentBudget
      : Math.max(spentBudget / Math.min(daysElapsed, 4), spentBudget * 0.3);

  const estimatedDailySpent = Math.min(dailyBudget, Number(rawDailySpend.toFixed(4)));
  const dailyPct = Math.min(100, Math.round((estimatedDailySpent / dailyBudget) * 100));

  const severity: 'healthy' | 'warning' | 'critical' =
    dailyPct >= 95 ? 'critical' : dailyPct >= 75 ? 'warning' : 'healthy';

  return {
    dailyBudget,
    estimatedDailySpent,
    dailyPct,
    severity,
  };
}

interface CampaignDailyBudgetWarningProps {
  campaigns: AdCampaign[];
  togglingCampaignId: string | null;
  onTogglePauseResume: (campaign: AdCampaign) => Promise<void>;
}

export function CampaignDailyBudgetWarning({
  campaigns,
  togglingCampaignId,
  onTogglePauseResume,
}: CampaignDailyBudgetWarningProps) {
  const flaggedCampaigns = campaigns
    .filter((c) => c.status === 'active' || c.status === 'paused')
    .map((campaign) => ({
      campaign,
      metrics: estimateDailyBudgetUsage(campaign),
    }))
    .filter(({ metrics }) => metrics.dailyBudget > 0 && metrics.dailyPct >= 75)
    .sort((a, b) => b.metrics.dailyPct - a.metrics.dailyPct);

  if (campaigns.length === 0) {
    return null;
  }

  if (flaggedCampaigns.length === 0) {
    return (
      <div className="px-5 py-2.5 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
        <span>
          Monitor Daily Budget: Seluruh kampanye aktif berada di bawah batas peringatan harian (&lt;75% daily limit).
        </span>
      </div>
    );
  }

  return (
    <div className="px-5 py-4 bg-amber-50/60 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/70 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-amber-950 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
          <span className="font-bold">
            Peringatan Mendekati Batas Daily Budget ({flaggedCampaigns.length} kampanye)
          </span>
        </div>
        <span className="text-[11px] text-amber-800 dark:text-amber-300">
          Gunakan toggle Pause/Resume cepat untuk mencegah kelebihan biaya harian.
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {flaggedCampaigns.map(({ campaign, metrics }) => {
          const isActive = campaign.status === 'active';
          const isCritical = metrics.severity === 'critical';
          const isBusy = togglingCampaignId === campaign.id;

          return (
            <div
              key={campaign.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {campaign.name}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                    Estimasi Harian: ${metrics.estimatedDailySpent.toFixed(2)} / ${metrics.dailyBudget.toFixed(2)}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={isActive}
                  aria-label={`${isActive ? 'Pause' : 'Resume'} kampanye ${campaign.name}`}
                  disabled={isBusy}
                  onClick={() => void onTogglePauseResume(campaign)}
                  className="inline-flex items-center gap-2 shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <span
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                      isActive
                        ? 'bg-emerald-600 dark:bg-emerald-500'
                        : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        isActive ? 'translate-x-4' : 'translate-x-1'
                      }`}
                    />
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      isActive
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {isBusy ? 'Menyimpan...' : isActive ? 'Active' : 'Paused'}
                  </span>
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span
                    className={`font-semibold ${
                      isCritical
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {isCritical ? 'Kritis: Hampir Mencapai Batas Harian' : 'Mendekati Limit Harian'}
                  </span>
                  <span className="font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200">
                    {metrics.dailyPct}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={metrics.dailyPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden"
                >
                  <div
                    className={`h-full rounded-full transition-all ${
                      isCritical
                        ? 'bg-red-600 dark:bg-red-500'
                        : 'bg-amber-500 dark:bg-amber-400'
                    }`}
                    style={{ width: `${metrics.dailyPct}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
