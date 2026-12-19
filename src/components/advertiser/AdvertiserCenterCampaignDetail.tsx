import React from 'react';
import {
  ArrowLeft,
  Copy,
  Edit3,
  ExternalLink,
  Pause,
  Play,
  Trash2,
} from 'lucide-react';
import { AdCampaign } from '../../types';
import { useCurrency } from '../../context/CurrencyContext';

interface AdvertiserCenterCampaignDetailProps {
  campaign?: AdCampaign;
  onBack: () => void;
  onEdit: (c: AdCampaign) => void;
  onToggleStatus: (c: AdCampaign) => void;
  onDuplicate: (c: AdCampaign) => void;
  onDelete: (c: AdCampaign) => void;
}

function safeUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const p = new URL(raw.trim());
    return p.protocol === 'http:' || p.protocol === 'https:' ? p.toString() : null;
  } catch {
    return null;
  }
}

export function AdvertiserCenterCampaignDetail({
  campaign,
  onBack,
  onEdit,
  onToggleStatus,
  onDuplicate,
  onDelete,
}: AdvertiserCenterCampaignDetailProps) {
  const { formatMoney } = useCurrency();

  if (!campaign) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
        <p className="text-sm font-bold text-slate-900 dark:text-white">
          Campaign tidak ditemukan
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          ID campaign tidak valid, sudah dihapus, atau bukan milik akun Advertiser Anda.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-semibold cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Campaign Saya</span>
        </button>
      </div>
    );
  }

  const impressions = Math.max(0, Number(campaign.impressions || 0));
  const validClicks = Math.max(0, Number(campaign.validClicks || 0));
  const invalidClicks = Math.max(0, Number(campaign.invalidClicks || 0));
  const totalBudget = Math.max(0, Number(campaign.totalBudget || 0));
  const spent = Math.max(0, Number(campaign.spentBudget || 0));
  const budgetPct = totalBudget > 0 ? Math.min(100, (spent / totalBudget) * 100) : 0;
  const ctr = impressions > 0 ? (validClicks / impressions) * 100 : 0;
  const cpc = validClicks > 0 ? spent / validClicks : 0;
  const cpm = impressions > 0 ? (spent / impressions) * 1000 : 0;
  const dest = safeUrl(campaign.destinationUrl);
  const st = String(campaign.status || 'draft').toLowerCase();
  const isPortraitVideo =
    String(campaign.adType || '').toLowerCase() === 'video' &&
    String((campaign as any).videoOrientation || '').toLowerCase() === 'portrait';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-600 cursor-pointer w-fit"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Campaign Saya</span>
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {(st === 'active' || st === 'paused') && (
            <button
              type="button"
              onClick={() => onToggleStatus(campaign)}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs font-semibold cursor-pointer"
            >
              {st === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{st === 'active' ? 'Pause' : 'Resume'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onDuplicate(campaign)}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-xs font-semibold cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Duplikasi</span>
          </button>
          <button
            type="button"
            onClick={() => onEdit(campaign)}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>Edit Campaign</span>
          </button>
          <button
            type="button"
            onClick={() => onDelete(campaign)}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 rounded-lg text-xs font-semibold cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hapus</span>
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{campaign.name}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
              ID: {campaign.id} · Format: {String(campaign.adType || 'banner').toUpperCase()} · Status: {st.replace('_', ' ').toUpperCase()}
            </p>
          </div>
        </div>
        {campaign.description && (
          <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300">{campaign.description}</p>
        )}
        {dest && (
          <a
            href={dest}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline break-all"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            <span>{dest}</span>
          </a>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        {[
          { label: 'Impression', value: impressions.toLocaleString('id-ID') },
          { label: 'Valid Clicks', value: validClicks.toLocaleString('id-ID') },
          { label: 'Invalid Clicks', value: invalidClicks.toLocaleString('id-ID') },
          { label: 'CTR', value: `${ctr.toFixed(2)}%` },
          { label: 'CPC Rata-rata', value: formatMoney(cpc) },
          { label: 'CPM Rata-rata', value: formatMoney(cpm) },
          { label: 'Total Budget', value: formatMoney(totalBudget) },
          { label: 'Total Spent', value: formatMoney(spent) },
        ].map((m) => (
          <div
            key={m.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
          >
            <p className="text-xs text-slate-500 dark:text-slate-400">{m.label}</p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              {m.value}
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Preview Kreatif</h2>
          {campaign.videoUrl ? (
            <div
              className={`bg-black rounded-xl overflow-hidden mx-auto ${
                isPortraitVideo ? 'aspect-[9/16] max-w-[280px]' : 'aspect-video w-full'
              }`}
            >
              <video
                src={campaign.videoUrl}
                poster={campaign.imageUrl || undefined}
                controls
                playsInline
                preload="metadata"
                className="w-full h-full object-contain"
              />
            </div>
          ) : campaign.imageUrl ? (
            <img
              src={campaign.imageUrl}
              alt={campaign.name}
              referrerPolicy="no-referrer"
              className="max-h-80 w-auto mx-auto rounded-lg object-contain border border-slate-200 dark:border-slate-800"
            />
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tidak ada media kreatif pada campaign ini.
            </p>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Budget &amp; Penargetan</h2>
          <div className="space-y-1.5">
            <div className="flex justify-between font-mono tabular-nums">
              <span className="text-slate-500">Progres Budget</span>
              <span className="font-semibold text-slate-900 dark:text-white">{budgetPct.toFixed(1)}%</span>
            </div>
            <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div className="h-full bg-blue-600" style={{ width: `${budgetPct}%` }} />
            </div>
          </div>
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 font-mono">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Daily Budget</span>
              <span className="text-slate-900 dark:text-white tabular-nums">{formatMoney(Number(campaign.dailyBudget || 0))}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Bid</span>
              <span className="text-slate-900 dark:text-white tabular-nums">
                {formatMoney(Number(campaign.bidRate || 0))} ({String(campaign.pricingModel || 'cpc').toUpperCase()})
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Negara</span>
              <span className="text-slate-900 dark:text-white text-right">
                {Array.isArray(campaign.geoTargetCountries) && campaign.geoTargetCountries.length
                  ? campaign.geoTargetCountries.join(', ')
                  : 'Global'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Perangkat</span>
              <span className="text-slate-900 dark:text-white text-right">
                {Array.isArray(campaign.targetDevices) && campaign.targetDevices.length
                  ? campaign.targetDevices.join(', ')
                  : 'Semua'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
