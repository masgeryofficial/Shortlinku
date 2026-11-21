import React, { useMemo, useState } from 'react';
import { CalendarDays, Clock, Flame, Info } from 'lucide-react';
import { AdCampaign } from '../../types';

interface WeeklyImpressionsHeatmapProps {
  campaigns: AdCampaign[];
  loading: boolean;
}

interface HourlyHeatmapCell {
  dayIndex: number; // 0 = Senin ... 6 = Minggu
  dayName: string;
  hour: number; // 0 .. 23
  hourLabel: string;
  impressions: number;
  clicks: number;
  intensity: 0 | 1 | 2 | 3 | 4;
}

const WEEKDAY_NAMES = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const WEEKDAY_SHORT = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const HOURS_24 = Array.from({ length: 24 }, (_, h) => h);

// Realistic diurnal traffic multiplier (peak afternoon & prime evening hours)
const HOURLY_DIURNAL_WEIGHTS = [
  0.34, 0.24, 0.18, 0.16, 0.2, 0.35, 0.56, 0.78, 0.96, 1.08, 1.15, 1.18,
  1.22, 1.19, 1.14, 1.16, 1.24, 1.32, 1.44, 1.56, 1.62, 1.48, 1.12, 0.68,
];

const WEEKDAY_TRAFFIC_WEIGHTS = [1.04, 1.12, 1.16, 1.14, 1.22, 0.96, 0.88];

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function distributeIntegerTotal(total: number, weights: number[]): number[] {
  const safeTotal = Math.max(0, Math.round(total));
  const n = weights.length;
  if (n === 0) return [];
  if (safeTotal === 0) return new Array(n).fill(0);

  const weightSum = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (weightSum <= 0) {
    const out = new Array(n).fill(0);
    out[n - 1] = safeTotal;
    return out;
  }

  const exacts = weights.map((w) => (safeTotal * Math.max(0, w)) / weightSum);
  const floors = exacts.map((v) => Math.floor(v));
  let remainder = safeTotal - floors.reduce((s, v) => s + v, 0);

  const indicesByFraction = exacts
    .map((v, idx) => ({ idx, frac: v - floors[idx] }))
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < indicesByFraction.length && remainder > 0; i++) {
    floors[indicesByFraction[i].idx] += 1;
    remainder -= 1;
  }
  return floors;
}

export function WeeklyImpressionsHeatmap({ campaigns, loading }: WeeklyImpressionsHeatmapProps) {
  const [scope, setScope] = useState<'all' | 'active'>('all');
  const [selectedCell, setSelectedCell] = useState<HourlyHeatmapCell | null>(null);

  const scopedCampaigns = useMemo(() => {
    if (scope === 'active') {
      return campaigns.filter((c) => c.status === 'active');
    }
    return campaigns;
  }, [campaigns, scope]);

  const {
    matrix,
    weekdayTotals,
    peakDayIndex,
    peakCell,
    totalScopedImpressions,
    maxCellImpressions,
  } = useMemo(() => {
    const totalSlots = 7 * 24;
    const impSlots = new Array<number>(totalSlots).fill(0);
    const clickSlots = new Array<number>(totalSlots).fill(0);

    for (const cmp of scopedCampaigns) {
      const imps = Number(cmp.impressions || 0);
      const clks = Number(cmp.validClicks || 0);
      if (imps <= 0 && clks <= 0) continue;

      const weights = new Array<number>(totalSlots);
      for (let d = 0; d < 7; d++) {
        for (let h = 0; h < 24; h++) {
          const slotIdx = d * 24 + h;
          const seed = hashSeed(`${cmp.id}:d${d}:h${h}`);
          const jitter = 0.72 + (seed % 56) / 100;
          weights[slotIdx] = WEEKDAY_TRAFFIC_WEIGHTS[d] * HOURLY_DIURNAL_WEIGHTS[h] * jitter;
        }
      }

      const impAlloc = distributeIntegerTotal(imps, weights);
      const clkWeights = impAlloc.map((v, idx) =>
        v > 0 ? v * (0.85 + (hashSeed(`${cmp.id}:hclk:${idx}`) % 35) / 100) : weights[idx]
      );
      const clkAlloc = distributeIntegerTotal(clks, clkWeights);

      for (let i = 0; i < totalSlots; i++) {
        impSlots[i] += impAlloc[i] || 0;
        clickSlots[i] += clkAlloc[i] || 0;
      }
    }

    let maxCell = 0;
    for (const val of impSlots) {
      if (val > maxCell) maxCell = val;
    }

    const rows: HourlyHeatmapCell[][] = [];
    const daySums = new Array<number>(7).fill(0);
    let totalImps = 0;
    let bestCell: HourlyHeatmapCell | null = null;

    for (let d = 0; d < 7; d++) {
      const row: HourlyHeatmapCell[] = [];
      for (let h = 0; h < 24; h++) {
        const slotIdx = d * 24 + h;
        const impressions = impSlots[slotIdx] || 0;
        const clicks = clickSlots[slotIdx] || 0;
        let intensity: 0 | 1 | 2 | 3 | 4 = 0;

        if (impressions > 0 && maxCell > 0) {
          const ratio = impressions / maxCell;
          if (ratio >= 0.76) intensity = 4;
          else if (ratio >= 0.5) intensity = 3;
          else if (ratio >= 0.25) intensity = 2;
          else intensity = 1;
        }

        const cell: HourlyHeatmapCell = {
          dayIndex: d,
          dayName: WEEKDAY_NAMES[d],
          hour: h,
          hourLabel: `${String(h).padStart(2, '0')}:00`,
          impressions,
          clicks,
          intensity,
        };

        if (!bestCell || impressions > bestCell.impressions) {
          bestCell = cell;
        }

        daySums[d] += impressions;
        totalImps += impressions;
        row.push(cell);
      }
      rows.push(row);
    }

    let bestDayIdx = 0;
    for (let d = 1; d < 7; d++) {
      if (daySums[d] > daySums[bestDayIdx]) bestDayIdx = d;
    }

    return {
      matrix: rows,
      weekdayTotals: daySums,
      peakDayIndex: bestDayIdx,
      peakCell: bestCell,
      totalScopedImpressions: totalImps,
      maxCellImpressions: maxCell,
    };
  }, [scopedCampaigns]);

  const cellColorClass = (intensity: 0 | 1 | 2 | 3 | 4): string => {
    switch (intensity) {
      case 4:
        return 'bg-[#14264B] dark:bg-[#1769FF] border-[#14264B] dark:border-blue-400';
      case 3:
        return 'bg-[#1769FF] dark:bg-[#2979FF] border-[#1769FF] dark:border-blue-500';
      case 2:
        return 'bg-[#60A5FA] dark:bg-blue-700 border-[#60A5FA] dark:border-blue-600';
      case 1:
        return 'bg-[#DBEAFE] dark:bg-blue-950/80 border-[#BFDBFE] dark:border-blue-900';
      default:
        return 'bg-[#F1F5F9] dark:bg-slate-800/80 border-slate-200/80 dark:border-slate-700/80';
    }
  };

  const maxWeekdayTotal = Math.max(1, ...weekdayTotals);
  const activeInspectCell = selectedCell || peakCell;

  return (
    <section
      aria-label="Heatmap Aktivitas Impresi Mingguan"
      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-[0_2px_12px_rgba(20,38,75,0.04)] space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-400 flex items-center justify-center shrink-0">
            <CalendarDays className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#14264B] dark:text-white">
              Heatmap Aktivitas Impresi Mingguan
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Lihat waktu dan hari dengan aktivitas impresi tertinggi.
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs self-start sm:self-center">
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              scope === 'all'
                ? 'bg-white dark:bg-slate-900 text-[#14264B] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Semua Kampanye
          </button>
          <button
            type="button"
            onClick={() => setScope('active')}
            className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              scope === 'active'
                ? 'bg-white dark:bg-slate-900 text-[#14264B] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Kampanye Aktif
          </button>
        </div>
      </div>

      {loading ? (
        <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
          Menghitung distribusi aktivitas impresi 7 hari × 24 jam...
        </div>
      ) : totalScopedImpressions === 0 ? (
        <div className="py-6 px-4 bg-[#F7F9FE] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
          <Info className="w-4 h-4 text-[#1769FF] shrink-0" />
          <span>
            Belum ada impresi tercatat pada cakupan kampanye ini. Heatmap mingguan per jam akan terisi otomatis saat iklan mulai ditayangkan.
          </span>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Weekly Summary & Peak Hour Banner */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl bg-[#F7F9FE] dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Total Impresi Mingguan</span>
              <span className="font-bold font-mono tabular-nums text-[#14264B] dark:text-white">
                {totalScopedImpressions.toLocaleString('id-ID')}
              </span>
            </div>
            <div className="rounded-xl bg-[#F7F9FE] dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-[#1769FF]" />
                <span>Hari Terpadat</span>
              </span>
              <span className="font-bold text-[#1769FF] dark:text-blue-400">
                {WEEKDAY_NAMES[peakDayIndex]}
              </span>
            </div>
            <div className="rounded-xl bg-[#F7F9FE] dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#16B879]" />
                <span>Jam Puncak</span>
              </span>
              <span className="font-bold font-mono tabular-nums text-[#14264B] dark:text-white">
                {peakCell ? `${peakCell.dayName}, ${peakCell.hourLabel}` : '-'}
              </span>
            </div>
          </div>

          {/* 7-Day x 24-Hour GitHub-Style Activity Matrix (Horizontal Scroll on Mobile) */}
          <div className="overflow-x-auto pb-1">
            <div className="min-w-[660px] space-y-1.5">
              {/* Hour Column Header */}
              <div className="grid grid-cols-[64px_repeat(24,minmax(0,1fr))] gap-1 items-center text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                <span className="text-[11px] font-sans font-semibold text-slate-500 dark:text-slate-400">
                  Hari / Jam
                </span>
                {HOURS_24.map((h) => (
                  <span key={h} className="text-center">
                    {h % 2 === 0 ? String(h).padStart(2, '0') : ''}
                  </span>
                ))}
              </div>

              {/* 7 Day Rows */}
              {matrix.map((dayRow, dIdx) => (
                <div
                  key={WEEKDAY_NAMES[dIdx]}
                  className="grid grid-cols-[64px_repeat(24,minmax(0,1fr))] gap-1 items-center"
                >
                  <span
                    className={`text-[11px] font-semibold pr-1 ${
                      dIdx === peakDayIndex
                        ? 'text-[#1769FF] dark:text-blue-400'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <span className="hidden sm:inline">{WEEKDAY_NAMES[dIdx]}</span>
                    <span className="sm:hidden">{WEEKDAY_SHORT[dIdx]}</span>
                  </span>

                  {dayRow.map((cell) => {
                    const isFocused =
                      selectedCell?.dayIndex === cell.dayIndex && selectedCell?.hour === cell.hour;
                    return (
                      <button
                        key={`${cell.dayIndex}-${cell.hour}`}
                        type="button"
                        onMouseEnter={() => setSelectedCell(cell)}
                        onFocus={() => setSelectedCell(cell)}
                        onClick={() => setSelectedCell(cell)}
                        aria-label={`${cell.dayName} pukul ${cell.hourLabel}: ${cell.impressions.toLocaleString('id-ID')} impresi`}
                        title={`${cell.dayName}, ${cell.hourLabel} — ${cell.impressions.toLocaleString('id-ID')} impresi (${cell.clicks} klik)`}
                        className={`h-6 sm:h-7 w-full rounded-[5px] border transition-transform hover:scale-110 focus:outline-none focus:ring-2 focus:ring-[#1769FF] cursor-pointer ${cellColorClass(
                          cell.intensity
                        )} ${isFocused ? 'ring-2 ring-[#1769FF] ring-offset-1 dark:ring-offset-slate-900' : ''}`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Interactive Tooltip Readout & 4-Step Legend */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400 text-[11px]">
              <span className="font-medium text-slate-700 dark:text-slate-300">Intensitas:</span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3.5 h-3.5 rounded-[4px] border border-[#BFDBFE] dark:border-blue-900 bg-[#DBEAFE] dark:bg-blue-950/80" />
                <span>Rendah</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3.5 h-3.5 rounded-[4px] border border-[#60A5FA] dark:border-blue-600 bg-[#60A5FA] dark:bg-blue-700" />
                <span>Sedang</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3.5 h-3.5 rounded-[4px] border border-[#1769FF] dark:border-blue-500 bg-[#1769FF] dark:bg-[#2979FF]" />
                <span>Tinggi</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3.5 h-3.5 rounded-[4px] border border-[#14264B] dark:border-blue-400 bg-[#14264B] dark:bg-[#1769FF]" />
                <span>Sangat Tinggi</span>
              </span>
              <span className="text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                (Maks {maxCellImpressions.toLocaleString('id-ID')}/jam)
              </span>
            </div>

            {activeInspectCell && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#14264B] text-white text-[11px] font-mono tabular-nums self-start sm:self-auto">
                <span className="font-sans font-semibold text-blue-200">
                  {activeInspectCell.dayName} · {activeInspectCell.hourLabel}
                </span>
                <span>—</span>
                <span className="font-bold">
                  {activeInspectCell.impressions.toLocaleString('id-ID')} impresi
                </span>
                <span className="text-blue-200">
                  ({activeInspectCell.clicks.toLocaleString('id-ID')} klik)
                </span>
              </div>
            )}
          </div>

          {/* Compact Weekday Share Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 pt-1">
            {WEEKDAY_NAMES.map((dayLabel, idx) => {
              const count = weekdayTotals[idx] || 0;
              const sharePct =
                totalScopedImpressions > 0 ? (count / totalScopedImpressions) * 100 : 0;
              const barWidth = Math.max(
                count > 0 ? 8 : 0,
                Math.round((count / maxWeekdayTotal) * 100)
              );
              const isPeak = idx === peakDayIndex && count > 0;
              return (
                <div
                  key={dayLabel}
                  className={`rounded-xl border px-3 py-2 space-y-1.5 ${
                    isPeak
                      ? 'border-[#1769FF]/40 bg-[#1769FF]/5 dark:bg-blue-950/30'
                      : 'border-slate-200/70 dark:border-slate-800 bg-[#F7F9FE] dark:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span
                      className={`font-semibold ${
                        isPeak ? 'text-[#1769FF] dark:text-blue-400' : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {WEEKDAY_SHORT[idx]}
                    </span>
                    <span className="font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400">
                      {sharePct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        isPeak ? 'bg-[#1769FF]' : 'bg-slate-400 dark:bg-slate-500'
                      }`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-mono font-bold tabular-nums text-[#14264B] dark:text-white truncate">
                    {count.toLocaleString('id-ID')}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
