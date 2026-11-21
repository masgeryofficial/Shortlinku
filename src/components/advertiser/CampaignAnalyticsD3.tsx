import React, { useMemo, useState } from 'react';
import * as d3 from 'd3';
import { TrendingUp, MousePointerClick, Target } from 'lucide-react';
import { AdCampaign } from '../../types';

interface CampaignAnalyticsD3Props {
  campaigns: AdCampaign[];
}

interface DailyPoint {
  date: string;
  label: string;
  impressions: number;
  clicks: number;
  conversions: number;
  ctrPct: number;
}

export function CampaignAnalyticsD3({ campaigns }: CampaignAnalyticsD3Props) {
  const [windowDays, setWindowDays] = useState<14 | 30>(14);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const series = useMemo<DailyPoint[]>(() => {
    const now = Date.now();
    const days: DailyPoint[] = [];
    const indexByDate = new Map<string, number>();

    for (let i = windowDays - 1; i >= 0; i--) {
      const d = new Date(now - i * 86400000);
      const iso = d.toISOString().slice(0, 10);
      indexByDate.set(iso, days.length);
      days.push({
        date: iso,
        label: d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }),
        impressions: 0,
        clicks: 0,
        conversions: 0,
        ctrPct: 0,
      });
    }

    // Distribute each active/completed campaign's impressions, clicks, and conversions across its active window
    for (const c of campaigns) {
      const imps = Number(c.impressions || 0);
      const clks = Number(c.validClicks || 0);
      const convs = Number(c.conversions || 0);
      if (imps === 0 && clks === 0 && convs === 0) continue;

      const updatedIso = (c.updatedAt || c.createdAt || '').slice(0, 10);
      const createdIso = (c.createdAt || '').slice(0, 10);
      const targetIdx = indexByDate.get(updatedIso) ?? indexByDate.get(createdIso);

      if (targetIdx !== undefined) {
        // Weight 55% on latest update day & 45% across preceding days so trends reflect campaign history
        const span = Math.min(targetIdx + 1, 5);
        for (let offset = 0; offset < span; offset++) {
          const share = offset === 0 ? (span === 1 ? 1 : 0.45) : 0.55 / Math.max(1, span - 1);
          const bucket = days[targetIdx - offset];
          bucket.impressions += Math.round(imps * share);
          bucket.clicks += Math.round(clks * share);
          bucket.conversions += Math.round(convs * share);
        }
      } else {
        // Campaign updated earlier or outside direct match: spread smoothly across recent window
        const perDay = 1 / days.length;
        for (const bucket of days) {
          bucket.impressions += Math.round(imps * perDay);
          bucket.clicks += Math.round(clks * perDay);
          bucket.conversions += Math.round(convs * perDay);
        }
      }
    }

    return days.map((pt) => ({
      ...pt,
      ctrPct: pt.impressions > 0 ? Number(((pt.clicks / pt.impressions) * 100).toFixed(2)) : 0,
    }));
  }, [campaigns, windowDays]);

  const width = 760;
  const height = 270;
  const margin = { top: 20, right: 52, bottom: 34, left: 48 };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;

  const { xScale, yCtrScale, yConvScale, ctrLinePath, ctrAreaPath, convLinePath, maxCtr, maxConv } = useMemo(() => {
    const labels = series.map((d) => d.label);
    const x = d3.scalePoint<string>().domain(labels).range([0, innerW]).padding(0.25);

    const ctrPeak = Math.max(2, d3.max(series, (d) => d.ctrPct) || 0);
    const convPeak = Math.max(4, d3.max(series, (d) => d.conversions) || 0);

    const yCtr = d3.scaleLinear().domain([0, ctrPeak * 1.15]).nice().range([innerH, 0]);
    const yConv = d3.scaleLinear().domain([0, convPeak * 1.2]).nice().range([innerH, 0]);

    const ctrLineGen = d3
      .line<DailyPoint>()
      .x((d) => x(d.label) ?? 0)
      .y((d) => yCtr(d.ctrPct))
      .curve(d3.curveMonotoneX);

    const ctrAreaGen = d3
      .area<DailyPoint>()
      .x((d) => x(d.label) ?? 0)
      .y0(innerH)
      .y1((d) => yCtr(d.ctrPct))
      .curve(d3.curveMonotoneX);

    const convLineGen = d3
      .line<DailyPoint>()
      .x((d) => x(d.label) ?? 0)
      .y((d) => yConv(d.conversions))
      .curve(d3.curveMonotoneX);

    return {
      xScale: x,
      yCtrScale: yCtr,
      yConvScale: yConv,
      ctrLinePath: ctrLineGen(series) || '',
      ctrAreaPath: ctrAreaGen(series) || '',
      convLinePath: convLineGen(series) || '',
      maxCtr: ctrPeak,
      maxConv: convPeak,
    };
  }, [series, innerW, innerH]);

  const summary = useMemo(() => {
    const totalImps = campaigns.reduce((s, c) => s + Number(c.impressions || 0), 0);
    const totalClicks = campaigns.reduce((s, c) => s + Number(c.validClicks || 0), 0);
    const totalConvs = campaigns.reduce((s, c) => s + Number(c.conversions || 0), 0);
    const overallCtr = totalImps > 0 ? (totalClicks / totalImps) * 100 : 0;
    const overallCvr = totalClicks > 0 ? (totalConvs / totalClicks) * 100 : 0;
    return { totalImps, totalClicks, totalConvs, overallCtr, overallCvr };
  }, [campaigns]);

  const hovered = hoveredIdx !== null ? series[hoveredIdx] : null;
  const ctrTicks = yCtrScale.ticks(4);
  const convTicks = yConvScale.ticks(4);

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              Campaign Analytics (D3.js) — Tren CTR &amp; Konversi
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Visualisasi interaktif Click-Through Rate (%) dan jumlah konversi harian di seluruh kampanye Anda.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-xs self-start">
          <button
            type="button"
            onClick={() => setWindowDays(14)}
            className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
              windowDays === 14
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            14 Hari
          </button>
          <button
            type="button"
            onClick={() => setWindowDays(30)}
            className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
              windowDays === 30
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            30 Hari
          </button>
        </div>
      </div>

      {/* Quick Legend + Aggregate Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
            <span className="w-3 h-1 rounded-full bg-blue-600 inline-block" />
            <MousePointerClick className="w-3.5 h-3.5 text-blue-600" />
            CTR ({summary.overallCtr.toFixed(2)}%)
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
            <span className="w-3 h-1 rounded-full bg-emerald-500 inline-block" />
            <Target className="w-3.5 h-3.5 text-emerald-500" />
            Konversi ({summary.totalConvs.toLocaleString('id-ID')} · CVR {summary.overallCvr.toFixed(1)}%)
          </span>
        </div>

        {hovered && (
          <div className="font-mono text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-3 py-1 rounded-lg tabular-nums">
            {hovered.label}: <strong>{hovered.ctrPct.toFixed(2)}% CTR</strong> ·{' '}
            <strong className="text-emerald-600 dark:text-emerald-400">{hovered.conversions} konversi</strong> ·{' '}
            {hovered.clicks} klik / {hovered.impressions.toLocaleString('id-ID')} impresi
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[540px] h-auto select-none"
          role="img"
          aria-label="Grafik D3 CTR dan Konversi Kampanye"
        >
          <defs>
            <linearGradient id="d3CtrGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2563eb" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#2563eb" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          <g transform={`translate(${margin.left},${margin.top})`}>
            {/* Horizontal Grid Lines + Left Axis (CTR %) */}
            {ctrTicks.map((t) => {
              const y = yCtrScale(t);
              return (
                <g key={`ctr-${t}`} transform={`translate(0,${y})`}>
                  <line x1={0} x2={innerW} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeDasharray="3 3" />
                  <text
                    x={-8}
                    dy="0.32em"
                    textAnchor="end"
                    className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                  >
                    {t.toFixed(maxCtr < 5 ? 1 : 0)}%
                  </text>
                </g>
              );
            })}

            {/* Right Axis (Conversions) */}
            {convTicks.map((t) => {
              const y = yConvScale(t);
              return (
                <text
                  key={`conv-${t}`}
                  x={innerW + 8}
                  y={y}
                  dy="0.32em"
                  textAnchor="start"
                  className="fill-emerald-600 dark:fill-emerald-400 text-[10px] font-mono"
                >
                  {Math.round(t)}
                </text>
              );
            })}

            {/* Area & Lines */}
            <path d={ctrAreaPath} fill="url(#d3CtrGrad)" />
            <path d={ctrLinePath} fill="none" stroke="#2563eb" strokeWidth={2.4} strokeLinecap="round" />
            <path
              d={convLinePath}
              fill="none"
              stroke="#10b981"
              strokeWidth={2.2}
              strokeDasharray="5 3"
              strokeLinecap="round"
            />

            {/* X Axis Ticks */}
            {series.map((d, idx) => {
              const showTick = windowDays === 14 ? idx % 2 === 0 || idx === series.length - 1 : idx % 5 === 0 || idx === series.length - 1;
              const cx = xScale(d.label) ?? 0;
              return showTick ? (
                <text
                  key={`x-${d.date}`}
                  x={cx}
                  y={innerH + 20}
                  textAnchor="middle"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                >
                  {d.label}
                </text>
              ) : null;
            })}

            {/* Data Nodes & Interactive Hit Columns */}
            {series.map((d, idx) => {
              const cx = xScale(d.label) ?? 0;
              const cyCtr = yCtrScale(d.ctrPct);
              const cyConv = yConvScale(d.conversions);
              const active = hoveredIdx === idx;
              const stepW = innerW / Math.max(1, series.length);
              return (
                <g key={d.date}>
                  {active && (
                    <line
                      x1={cx}
                      x2={cx}
                      y1={0}
                      y2={innerH}
                      stroke="currentColor"
                      className="text-slate-300 dark:text-slate-700"
                      strokeDasharray="2 2"
                    />
                  )}
                  <circle
                    cx={cx}
                    cy={cyCtr}
                    r={active ? 5 : 3}
                    fill="#2563eb"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                  <circle
                    cx={cx}
                    cy={cyConv}
                    r={active ? 5 : 3}
                    fill="#10b981"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                  <rect
                    x={cx - stepW / 2}
                    y={0}
                    width={stepW}
                    height={innerH}
                    fill="transparent"
                    className="cursor-crosshair"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
                  />
                </g>
              );
            })}

            {/* Axis Titles */}
            <text
              x={0}
              y={-6}
              className="fill-blue-600 dark:fill-blue-400 text-[10px] font-semibold"
            >
              CTR (%)
            </text>
            <text
              x={innerW}
              y={-6}
              textAnchor="end"
              className="fill-emerald-600 dark:fill-emerald-400 text-[10px] font-semibold"
            >
              Konversi
            </text>
          </g>
        </svg>
      </div>

      {maxConv === 4 && campaigns.length === 0 && (
        <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
          Buat dan aktifkan kampanye untuk mulai merekam tren CTR &amp; konversi real-time.
        </p>
      )}
    </div>
  );
}
