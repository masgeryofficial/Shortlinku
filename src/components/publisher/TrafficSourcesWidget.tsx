import React, { useMemo, useState } from 'react';
import { PieChart as PieChartIcon, Link2 } from 'lucide-react';
import { formatUsdClean } from '../../lib/defaults';
import { LinkClick } from '../../types';

export type TrafficSourceCategory = 'social' | 'direct' | 'search' | 'referral';

export interface TrafficSourceBucket {
  id: TrafficSourceCategory;
  label: string;
  subtitle: string;
  color: string;
  darkStrokeColor?: string;
  count: number;
  validCount: number;
  earned: number;
  pct: number;
  topDomains: { domain: string; count: number }[];
}

const CATEGORY_META: Record<
  TrafficSourceCategory,
  { label: string; subtitle: string; color: string }
> = {
  social: {
    label: 'Social Media',
    subtitle: 'Facebook, Instagram, TikTok, X, YouTube, WA, Telegram',
    color: '#2563EB', // Cobalt blue
  },
  direct: {
    label: 'Direct',
    subtitle: 'Akses langsung, bookmark, atau tanpa referrer',
    color: '#0D9488', // Deep teal
  },
  search: {
    label: 'Search',
    subtitle: 'Google, Bing, Yahoo, DuckDuckGo, Yandex',
    color: '#D97706', // Warm amber
  },
  referral: {
    label: 'Referral',
    subtitle: 'Website eksternal, blog, forum & portal lainnya',
    color: '#6366F1', // Crisp indigo
  },
};

const SOCIAL_DOMAINS = [
  'facebook.com',
  'fb.com',
  'fb.me',
  'instagram.com',
  't.co',
  'twitter.com',
  'x.com',
  'tiktok.com',
  'youtube.com',
  'youtu.be',
  'linkedin.com',
  'lnkd.in',
  'reddit.com',
  'pinterest.com',
  'pin.it',
  'threads.net',
  'snapchat.com',
  'discord.com',
  'discord.gg',
  't.me',
  'telegram.me',
  'telegram.org',
  'wa.me',
  'whatsapp.com',
  'line.me',
  'vk.com',
  'tumblr.com',
  'quora.com',
];

const SEARCH_DOMAINS = [
  'bing.com',
  'yahoo.com',
  'duckduckgo.com',
  'baidu.com',
  'ecosia.org',
  'ask.com',
  'search.brave.com',
  'qwant.com',
  'startpage.com',
  'aol.com',
  'naver.com',
  'seznam.cz',
];

function extractHostname(raw: string): { host: string; pathname: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
    return {
      host: u.hostname.toLowerCase().replace(/^www\./, ''),
      pathname: u.pathname || '/',
    };
  } catch {
    return null;
  }
}

function matchesDomainList(host: string, list: string[]): boolean {
  return list.some((d) => host === d || host.endsWith(`.${d}`));
}

export function classifyTrafficSource(
  rawReferrer?: string,
  appHost?: string
): { category: TrafficSourceCategory; displayDomain: string } {
  const ref = (rawReferrer || '').trim();
  if (!ref || ref === '-' || /^direct$/i.test(ref) || /^unknown$/i.test(ref) || /^none$/i.test(ref)) {
    return { category: 'direct', displayDomain: 'Direct' };
  }

  // Handle utm/tag fallback labels such as "social:instagram" or plain hostnames
  const parsed = extractHostname(ref);
  if (!parsed || !parsed.host) {
    return { category: 'direct', displayDomain: 'Direct' };
  }

  const { host, pathname } = parsed;
  const cleanAppHost = (appHost || '').toLowerCase().replace(/^www\./, '');

  // Internal gate redirects from the same Shortlinku origin count as Direct unless external referrer was recorded
  if (
    cleanAppHost &&
    host === cleanAppHost &&
    (pathname.startsWith('/s/') || pathname.startsWith('/direct/') || pathname === '/')
  ) {
    return { category: 'direct', displayDomain: 'Direct' };
  }

  if (matchesDomainList(host, SOCIAL_DOMAINS)) {
    return { category: 'social', displayDomain: host };
  }

  // Google country TLDs (google.com, google.co.id, google.de, etc.) & Yandex country TLDs
  if (
    /^([a-z0-9-]+\.)?google\.[a-z.]{2,}$/i.test(host) ||
    /^([a-z0-9-]+\.)?yandex\.[a-z.]{2,}$/i.test(host) ||
    matchesDomainList(host, SEARCH_DOMAINS)
  ) {
    return { category: 'search', displayDomain: host };
  }

  return { category: 'referral', displayDomain: host };
}

interface TrafficSourcesWidgetProps {
  clicks: LinkClick[];
  loading?: boolean;
  onCreateLink?: () => void;
}

export function TrafficSourcesWidget({
  clicks,
  loading = false,
  onCreateLink,
}: TrafficSourcesWidgetProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'valid'>('all');
  const [selectedId, setSelectedId] = useState<TrafficSourceCategory | null>(null);
  const [hoveredId, setHoveredId] = useState<TrafficSourceCategory | null>(null);

  const currentHost =
    typeof window !== 'undefined' ? window.location.hostname : '';

  const filteredClicks = useMemo(
    () => (filterMode === 'valid' ? clicks.filter((c) => c.isValid) : clicks),
    [clicks, filterMode]
  );

  const { buckets, activeSlices, totalCount } = useMemo(() => {
    const accum: Record<
      TrafficSourceCategory,
      { count: number; validCount: number; earned: number; domains: Map<string, number> }
    > = {
      social: { count: 0, validCount: 0, earned: 0, domains: new Map() },
      direct: { count: 0, validCount: 0, earned: 0, domains: new Map() },
      search: { count: 0, validCount: 0, earned: 0, domains: new Map() },
      referral: { count: 0, validCount: 0, earned: 0, domains: new Map() },
    };

    for (const click of filteredClicks) {
      const { category, displayDomain } = classifyTrafficSource(click.referrer, currentHost);
      const entry = accum[category];
      entry.count += 1;
      if (click.isValid) entry.validCount += 1;
      entry.earned += Number(click.earnedAmount || 0);
      entry.domains.set(displayDomain, (entry.domains.get(displayDomain) || 0) + 1);
    }

    const total = filteredClicks.length;
    const order: TrafficSourceCategory[] = ['social', 'direct', 'search', 'referral'];

    const list: TrafficSourceBucket[] = order
      .map((id) => {
        const meta = CATEGORY_META[id];
        const data = accum[id];
        const topDomains = Array.from(data.domains.entries())
          .map(([domain, count]) => ({ domain, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 4);
        return {
          id,
          label: meta.label,
          subtitle: meta.subtitle,
          color: meta.color,
          count: data.count,
          validCount: data.validCount,
          earned: data.earned,
          pct: total > 0 ? (data.count / total) * 100 : 0,
          topDomains,
        };
      })
      .sort((a, b) => b.count - a.count);

    return {
      buckets: list,
      activeSlices: list.filter((b) => b.count > 0),
      totalCount: total,
    };
  }, [filteredClicks, currentHost]);

  const focusedId = hoveredId ?? selectedId;
  const focusedBucket = focusedId ? buckets.find((b) => b.id === focusedId) || null : null;

  // Build SVG Pie paths (radius 88 around center 110,110 in 220x220 viewBox)
  const cx = 110;
  const cy = 110;
  const r = 88;

  const pieSlices = useMemo(() => {
    if (totalCount === 0 || activeSlices.length === 0) return [];
    let currentAngle = -90; // Start at 12 o'clock

    return activeSlices.map((bucket) => {
      const sweep = (bucket.count / totalCount) * 360;
      const startAngle = currentAngle;
      const endAngle = currentAngle + sweep;
      const midAngle = startAngle + sweep / 2;
      currentAngle = endAngle;

      const startRad = (startAngle * Math.PI) / 180;
      const endRad = (endAngle * Math.PI) / 180;
      const midRad = (midAngle * Math.PI) / 180;

      const x1 = cx + r * Math.cos(startRad);
      const y1 = cy + r * Math.sin(startRad);
      const x2 = cx + r * Math.cos(endRad);
      const y2 = cy + r * Math.sin(endRad);
      const largeArc = sweep > 180 ? 1 : 0;

      const pathData = `M ${cx} ${cy} L ${x1.toFixed(3)} ${y1.toFixed(3)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(3)} ${y2.toFixed(3)} Z`;

      // Subtle pop-out translation along mid-angle when active
      const popX = Math.cos(midRad) * 5;
      const popY = Math.sin(midRad) * 5;

      return {
        bucket,
        pathData,
        popX,
        popY,
        isFullCircle: activeSlices.length === 1 || sweep >= 359.95,
      };
    });
  }, [activeSlices, totalCount]);

  return (
    <section
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-5"
      aria-labelledby="traffic-sources-heading"
    >
      {/* Header + Filter Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="traffic-sources-heading" className="text-sm font-bold text-slate-900 dark:text-white">
            Traffic Sources
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Distribusi asal pengunjung ·{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
              {totalCount.toLocaleString('id-ID')}
            </span>{' '}
            {filterMode === 'valid' ? 'klik valid' : 'total klik'}
          </p>
        </div>

        <div
          className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
          role="group"
          aria-label="Filter sumber traffic"
        >
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              filterMode === 'all'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Semua
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('valid')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              filterMode === 'valid'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Valid Saja
          </button>
        </div>
      </div>

      {/* Body: Loading / Empty / Populated Pie Chart */}
      {loading && clicks.length === 0 ? (
        <div className="flex flex-col sm:flex-row items-center gap-6 py-4 animate-pulse">
          <div className="w-44 h-44 rounded-full bg-slate-100 dark:bg-slate-800 shrink-0" />
          <div className="flex-1 w-full space-y-3">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="h-8 bg-slate-100 dark:bg-slate-800 rounded-lg w-full" />
            ))}
          </div>
        </div>
      ) : totalCount === 0 ? (
        <div className="flex flex-col sm:flex-row items-center gap-6 py-3">
          <div className="shrink-0">
            <svg width="176" height="176" viewBox="0 0 220 220" aria-hidden="true">
              <circle
                cx={cx}
                cy={cy}
                r={r}
                className="fill-slate-100 dark:fill-slate-800 stroke-slate-200 dark:stroke-slate-700"
                strokeWidth="2"
                strokeDasharray="6 4"
              />
              <text
                x={cx}
                y={cy - 4}
                textAnchor="middle"
                className="fill-slate-400 dark:fill-slate-500 text-[13px] font-semibold"
              >
                0 Klik
              </text>
              <text
                x={cx}
                y={cy + 15}
                textAnchor="middle"
                className="fill-slate-400 dark:fill-slate-500 text-[11px]"
              >
                Belum ada data
              </text>
            </svg>
          </div>
          <div className="space-y-2.5 text-center sm:text-left">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <PieChartIcon className="w-4 h-4 text-slate-400" />
              <span>
                {clicks.length > 0 && filterMode === 'valid'
                  ? 'Belum ada klik valid tercatat'
                  : 'Belum ada data sumber pengunjung'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-xs">
              {clicks.length > 0 && filterMode === 'valid'
                ? 'Ubah filter ke "Semua" untuk melihat seluruh lalu lintas yang tercatat.'
                : 'Bagikan Short Link atau Direct Link Anda di media sosial, website, atau mesin pencari untuk melihat komposisi sumber pengunjung.'}
            </p>
            {onCreateLink && clicks.length === 0 && (
              <button
                type="button"
                onClick={onCreateLink}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer transition-colors"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Buat Short Link</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-center gap-6">
            {/* SVG Pie Chart */}
            <div className="relative shrink-0 flex flex-col items-center">
              <svg
                width="196"
                height="196"
                viewBox="0 0 220 220"
                role="img"
                aria-label="Diagram lingkaran distribusi Traffic Sources"
                className="overflow-visible select-none"
              >
                {pieSlices.map(({ bucket, pathData, popX, popY, isFullCircle }) => {
                  const isActive = focusedId === bucket.id;
                  const isDimmed = focusedId !== null && !isActive;

                  if (isFullCircle) {
                    return (
                      <circle
                        key={bucket.id}
                        cx={cx}
                        cy={cy}
                        r={r}
                        fill={bucket.color}
                        onMouseEnter={() => setHoveredId(bucket.id)}
                        onMouseLeave={() => setHoveredId(null)}
                        onClick={() =>
                          setSelectedId((prev) => (prev === bucket.id ? null : bucket.id))
                        }
                        className="cursor-pointer transition-opacity duration-150 stroke-white dark:stroke-slate-900"
                        strokeWidth={2}
                        style={{ opacity: isDimmed ? 0.35 : 1 }}
                      >
                        <title>
                          {bucket.label}: {bucket.count} klik ({bucket.pct.toFixed(1)}%)
                        </title>
                      </circle>
                    );
                  }

                  return (
                    <path
                      key={bucket.id}
                      d={pathData}
                      fill={bucket.color}
                      onMouseEnter={() => setHoveredId(bucket.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onClick={() =>
                        setSelectedId((prev) => (prev === bucket.id ? null : bucket.id))
                      }
                      className="cursor-pointer transition-[transform,opacity] duration-150 stroke-white dark:stroke-slate-900"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      style={{
                        opacity: isDimmed ? 0.35 : 1,
                        transform: isActive
                          ? `translate(${popX.toFixed(2)}px, ${popY.toFixed(2)}px)`
                          : 'translate(0px, 0px)',
                      }}
                    >
                      <title>
                        {bucket.label}: {bucket.count} klik ({bucket.pct.toFixed(1)}%)
                      </title>
                    </path>
                  );
                })}
              </svg>
            </div>

            {/* Category Breakdown Legend Table */}
            <div className="flex-1 w-full min-w-0 divide-y divide-slate-100 dark:divide-slate-800">
              {buckets.map((bucket) => {
                const isActive = focusedId === bucket.id;
                const isSelected = selectedId === bucket.id;
                return (
                  <button
                    key={bucket.id}
                    type="button"
                    onMouseEnter={() => setHoveredId(bucket.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() =>
                      setSelectedId((prev) => (prev === bucket.id ? null : bucket.id))
                    }
                    className={`w-full py-2.5 px-2.5 -mx-2.5 first:pt-2 last:pb-2 flex items-center justify-between gap-3 text-left rounded-lg transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-slate-100/90 dark:bg-slate-800/90'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: bucket.color }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {bucket.label}
                          {isSelected && (
                            <span className="ml-1.5 text-[10px] font-medium text-blue-700 dark:text-blue-400">
                              · Dipilih
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {bucket.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-baseline gap-3 shrink-0 font-mono tabular-nums">
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        {bucket.count.toLocaleString('id-ID')}
                      </span>
                      <span className="text-xs font-bold text-slate-900 dark:text-white w-12 text-right">
                        {bucket.pct.toFixed(1)}%
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Focused Source Detail / Top Referrers */}
          {focusedBucket && focusedBucket.count > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: focusedBucket.color }}
                  aria-hidden="true"
                />
                <span className="font-semibold text-slate-900 dark:text-white">
                  {focusedBucket.label}
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                  {focusedBucket.validCount.toLocaleString('id-ID')} valid
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-mono tabular-nums font-medium">
                  {formatUsdClean(focusedBucket.earned)}
                </span>
              </div>

              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-full">
                {focusedBucket.topDomains.map((d, i) => (
                  <React.Fragment key={d.domain}>
                    {i > 0 && <span className="mx-1.5">·</span>}
                    <span className="font-mono">
                      {d.domain} ({d.count})
                    </span>
                  </React.Fragment>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
