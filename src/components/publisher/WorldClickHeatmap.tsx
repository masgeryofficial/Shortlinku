import React, { useMemo, useState } from 'react';
import * as d3 from 'd3';
import { feature } from 'topojson-client';
import worldAtlas from 'world-atlas/countries-110m.json';
import { Globe } from 'lucide-react';
import { LinkClick } from '../../types';

// Mapping ISO-2 codes recorded in Firestore clicks to ISO-3166 numeric codes used by world-atlas
const ISO2_TO_NUMERIC: Record<string, string> = {
  ID: '360',
  US: '840',
  GB: '826',
  UK: '826',
  SG: '702',
  MY: '458',
  AU: '036',
  DE: '276',
  FR: '250',
  NL: '528',
  JP: '392',
  IN: '356',
  CA: '124',
  BR: '076',
  KR: '410',
  TH: '764',
  VN: '704',
  PH: '608',
  RU: '643',
  CN: '156',
  ES: '724',
  IT: '380',
  TR: '792',
  SA: '682',
  AE: '784',
  MX: '484',
  AR: '032',
  ZA: '710',
  NG: '566',
  EG: '818',
  PK: '586',
  BD: '050',
  TW: '158',
  HK: '344',
  PL: '616',
  SE: '752',
  NO: '578',
  FI: '246',
  PT: '620',
  CH: '756',
  AT: '040',
  BE: '056',
  IE: '372',
  NZ: '554',
};

const NUMERIC_TO_ISO2: Record<string, string> = Object.fromEntries(
  Object.entries(ISO2_TO_NUMERIC).map(([k, v]) => [v, k])
);

export function WorldClickHeatmap({ clicks }: { clicks: LinkClick[] }) {
  const [hovered, setHovered] = useState<{ name: string; code: string; count: number } | null>(null);

  const { features, pathGen, countsByNumeric, topCountries, maxClicks } = useMemo(() => {
    const topo: any = worldAtlas;
    const geo: any = feature(topo, topo.objects.countries);
    const projection = d3.geoNaturalEarth1().fitSize([800, 380], geo);
    const gen = d3.geoPath().projection(projection);

    const byNumeric = new Map<string, number>();
    const byIso2 = new Map<string, number>();
    for (const c of clicks) {
      const iso = String(c.country || 'ID').toUpperCase().slice(0, 2);
      byIso2.set(iso, (byIso2.get(iso) || 0) + 1);
      const num = ISO2_TO_NUMERIC[iso];
      if (num) byNumeric.set(num, (byNumeric.get(num) || 0) + 1);
    }

    const sortedTop = Array.from(byIso2.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([code, count]) => ({ code, count }));

    const maxVal = Math.max(1, ...Array.from(byNumeric.values()));
    return {
      features: Array.isArray(geo?.features) ? geo.features : [],
      pathGen: gen,
      countsByNumeric: byNumeric,
      topCountries: sortedTop,
      maxClicks: maxVal,
    };
  }, [clicks]);

  const colorScale = useMemo(
    () => d3.scaleSequential(d3.interpolateBlues).domain([0, Math.max(1, maxClicks)]),
    [maxClicks]
  );

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Globe className="w-4 h-4 text-blue-600" />
            <span>Peta Sebaran Klik Geografis (D3.js Heatmap)</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Visualisasi negara asal pengunjung berdasarkan event klik dari Firestore
          </p>
        </div>
        {hovered ? (
          <div className="px-3 py-1 rounded-lg bg-slate-900 text-white text-xs font-medium tabular-nums">
            {hovered.name} ({hovered.code || '-'}): <strong>{hovered.count}</strong> klik
          </div>
        ) : (
          <span className="text-[11px] text-slate-400">Arahkan kursor ke negara pada peta</span>
        )}
      </div>

      <div className="w-full overflow-hidden rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 p-2">
        <svg viewBox="0 0 800 380" className="w-full h-auto max-h-[340px]" role="img" aria-label="World click heatmap">
          {features.map((feat: any, idx: number) => {
            const numId = String(feat.id || '').padStart(3, '0');
            const count = countsByNumeric.get(numId) || 0;
            const dAttr = pathGen(feat) || '';
            const fillColor = count > 0 ? colorScale(count) : undefined;
            const iso2 = NUMERIC_TO_ISO2[numId] || '';
            const countryName = String(feat.properties?.name || iso2 || 'Wilayah');
            return (
              <path
                key={feat.id || idx}
                d={dAttr}
                fill={fillColor || '#E2E8F0'}
                stroke="#94A3B8"
                strokeWidth={0.45}
                className="transition-opacity hover:opacity-80 cursor-pointer dark:stroke-slate-700"
                onMouseEnter={() => setHovered({ name: countryName, code: iso2, count })}
                onMouseLeave={() => setHovered(null)}
              />
            );
          })}
        </svg>
      </div>

      {topCountries.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5 pt-1">
          {topCountries.map((item) => (
            <div
              key={item.code}
              className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs tabular-nums"
            >
              <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{item.code}</span>
              <span className="font-semibold text-blue-600 dark:text-blue-400">{item.count} klik</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
