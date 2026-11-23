import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Globe,
  Monitor,
  ShieldAlert,
  MousePointerClick,
  CheckCircle2,
  DollarSign,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { DirectLink, LinkClick, ShortLink, UserProfile } from '../../types';
import { formatUsdClean } from '../../lib/defaults';
import { VerificationBadge } from '../VerificationBadge';

interface BreakdownItem {
  label: string;
  total: number;
  valid: number;
  invalid: number;
}

interface TrafficDetailsPayload {
  user: UserProfile;
  summary: {
    totalClicks: number;
    validClicks: number;
    invalidClicks: number;
    validRatePct: number;
    earningsUsd: number;
    shortLinksCount: number;
    directLinksCount: number;
    websitesCount: number;
    campaignsCount: number;
  };
  series: {
    daily: { date: string; total: number; valid: number; invalid: number; earningsUsd: number }[];
    weekly: { period: string; total: number; valid: number; invalid: number }[];
    monthly: { period: string; total: number; valid: number; invalid: number }[];
  };
  breakdowns: {
    countries: BreakdownItem[];
    devices: BreakdownItem[];
    browsers: BreakdownItem[];
    osList: BreakdownItem[];
    referrers: BreakdownItem[];
  };
  links: {
    shortLinks: ShortLink[];
    directLinks: DirectLink[];
  };
  clickEvents: LinkClick[];
  invalidEvents: LinkClick[];
}

interface AdminUserTrafficPageProps {
  user: UserProfile;
  sectionLabel: string;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onBack: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const AdminUserTrafficPage: React.FC<AdminUserTrafficPageProps> = ({
  user,
  sectionLabel,
  getAuthHeaders,
  onBack,
  onNotify,
}) => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<TrafficDetailsPayload | null>(null);
  const [granularity, setGranularity] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [eventFilter, setEventFilter] = useState<'all' | 'valid' | 'invalid'>('all');

  const fetchDetails = async () => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`/api/admin/users/${encodeURIComponent(user.uid)}/traffic-details`, {
        headers,
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json) {
        throw new Error(json?.error || 'Gagal memuat detail traffic pengguna.');
      }
      setData(json);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memuat detail traffic pengguna.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchDetails();
  }, [user.uid]);

  const targetUser = data?.user || user;
  const chartData: {
    name: string;
    total: number;
    valid: number;
    invalid: number;
    earningsUsd?: number;
  }[] =
    granularity === 'daily'
      ? (data?.series.daily || []).map((d) => ({ ...d, name: d.date }))
      : granularity === 'weekly'
      ? (data?.series.weekly || []).map((w) => ({ ...w, name: w.period }))
      : (data?.series.monthly || []).map((m) => ({ ...m, name: m.period }));

  const filteredEvents = (data?.clickEvents || []).filter((c) => {
    if (eventFilter === 'valid') return c.isValid && !c.isBot;
    if (eventFilter === 'invalid') return !c.isValid || c.isBot;
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Back */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <button type="button" onClick={onBack} className="hover:underline cursor-pointer">
              Admin Panel
            </button>
            <span>/</span>
            <button type="button" onClick={onBack} className="hover:underline cursor-pointer">
              {sectionLabel}
            </button>
            <span>/</span>
            <span className="font-semibold text-slate-900 dark:text-white">Detail Traffic</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Detail Traffic Akun — {targetUser.fullName}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void fetchDetails()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Segarkan Data</span>
          </button>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali</span>
          </button>
        </div>
      </div>

      {/* Account Header Summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          {targetUser.avatarUrl ? (
            <img
              src={targetUser.avatarUrl}
              alt={targetUser.fullName}
              className="w-12 h-12 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-full bg-[#2563EB] text-white text-base font-bold flex items-center justify-center shrink-0">
              {(targetUser.fullName || targetUser.username || 'U').charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">{targetUser.fullName}</h2>
              <VerificationBadge user={targetUser} size="sm" />
            </div>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
              @{targetUser.username} · {targetUser.email || '-'} · UID: {targetUser.uid}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <p className="text-slate-500 dark:text-slate-400">Role</p>
            <p className="font-mono font-bold uppercase text-slate-900 dark:text-white">{targetUser.role}</p>
          </div>
          <div>
            <p className="text-slate-500 dark:text-slate-400">Status</p>
            <p className="font-mono font-bold uppercase text-slate-900 dark:text-white">{targetUser.status}</p>
          </div>
          <div>
            <p className="text-slate-500 dark:text-slate-400">Total Tautan</p>
            <p className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
              {(data?.summary.shortLinksCount ?? 0) + (data?.summary.directLinksCount ?? 0)}
            </p>
          </div>
        </div>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total Klik</span>
            <MousePointerClick className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {(data?.summary.totalClicks ?? 0).toLocaleString('id-ID')}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Klik Valid</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {(data?.summary.validClicks ?? 0).toLocaleString('id-ID')}
          </p>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            Validitas: {data?.summary.validRatePct ?? 0}%
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Traffic Invalid / Bot</span>
            <ShieldAlert className="w-4 h-4 text-red-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
            {(data?.summary.invalidClicks ?? 0).toLocaleString('id-ID')}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Estimasi Pendapatan</span>
            <DollarSign className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatUsdClean(data?.summary.earningsUsd ?? 0)}
          </p>
        </div>
      </div>

      {/* Time-Series Chart */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Grafik Performa Traffic</h3>
          </div>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
            {(['daily', 'weekly', 'monthly'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                  granularity === g
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {g === 'daily' ? 'Harian' : g === 'weekly' ? 'Mingguan' : 'Bulanan'}
              </button>
            ))}
          </div>
        </div>

        {chartData.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada riwayat klik untuk menampilkan grafik traffic.
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="valid" name="Klik Valid" fill="#10B981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="invalid" name="Invalid / Bot" fill="#EF4444" radius={[4, 4, 0, 0]} />
                <Line type="monotone" dataKey="total" name="Total Klik" stroke="#2563EB" strokeWidth={2} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Breakdowns: Country, Device, Browser/OS, Referrer */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { title: 'Negara Pengunjung', icon: Globe, items: data?.breakdowns.countries || [] },
          { title: 'Jenis Perangkat', icon: Monitor, items: data?.breakdowns.devices || [] },
          { title: 'Browser & OS', icon: ExternalLink, items: [...(data?.breakdowns.browsers || []), ...(data?.breakdowns.osList || [])].slice(0, 8) },
          { title: 'Sumber Referrer', icon: BarChart3, items: data?.breakdowns.referrers || [] },
        ].map((box) => {
          const IconComp = box.icon;
          return (
            <div
              key={box.title}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <IconComp className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>{box.title}</span>
              </div>
              {box.items.length === 0 ? (
                <p className="text-xs text-slate-400">Belum ada data.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {box.items.slice(0, 6).map((item, idx) => (
                    <div key={`${item.label}-${idx}`} className="flex items-center justify-between gap-2">
                      <span className="truncate text-slate-700 dark:text-slate-300">{item.label}</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white shrink-0">
                        {item.total}{' '}
                        <span className="text-[10px] text-emerald-700 dark:text-emerald-400">({item.valid})</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* User Links Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Tautan Milik Pengguna ({(data?.links.shortLinks.length ?? 0) + (data?.links.directLinks.length ?? 0)})
          </h3>
        </div>
        {(data?.links.shortLinks.length ?? 0) === 0 && (data?.links.directLinks.length ?? 0) === 0 ? (
          <p className="p-5 text-xs text-slate-500">Pengguna ini belum memiliki Short Link maupun Direct Link.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="py-2.5 px-4">Slug / Kode</th>
                  <th className="py-2.5 px-4">Tipe</th>
                  <th className="py-2.5 px-4">URL Tujuan</th>
                  <th className="py-2.5 px-4 text-right">Klik (Valid / Total)</th>
                  <th className="py-2.5 px-4 text-right">Pendapatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data?.links.shortLinks || []).map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-4 font-mono font-semibold text-blue-700 dark:text-blue-400">/{l.slug}</td>
                    <td className="py-2.5 px-4 uppercase text-[11px] font-mono">Short Link</td>
                    <td className="py-2.5 px-4 max-w-[300px] truncate text-slate-600 dark:text-slate-300">{l.originalUrl}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {l.validClicks} / {l.totalClicks}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatUsdClean(l.earnings)}</td>
                  </tr>
                ))}
                {(data?.links.directLinks || []).map((d) => (
                  <tr key={d.id}>
                    <td className="py-2.5 px-4 font-mono font-semibold text-emerald-700 dark:text-emerald-400">/direct/{d.code}</td>
                    <td className="py-2.5 px-4 uppercase text-[11px] font-mono">Direct Link</td>
                    <td className="py-2.5 px-4 max-w-[300px] truncate text-slate-600 dark:text-slate-300">{d.destinationUrl}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {d.validClicks} / {d.totalClicks}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatUsdClean(d.earnings)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Click & Fraud Log Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Riwayat Log Traffic &amp; Deteksi Anomali ({filteredEvents.length})
          </h3>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
            {(['all', 'valid', 'invalid'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setEventFilter(f)}
                className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                  eventFilter === f
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {f === 'all' ? 'Semua' : f === 'valid' ? 'Valid' : 'Mencurigakan / Bot'}
              </button>
            ))}
          </div>
        </div>
        {filteredEvents.length === 0 ? (
          <p className="p-5 text-xs text-slate-500">Belum ada catatan aktivitas klik pada filter ini.</p>
        ) : (
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 sticky top-0">
                <tr>
                  <th className="py-2.5 px-4">Waktu</th>
                  <th className="py-2.5 px-4">Negara</th>
                  <th className="py-2.5 px-4">Perangkat / OS / Browser</th>
                  <th className="py-2.5 px-4">Referrer</th>
                  <th className="py-2.5 px-4">Validitas / Keterangan</th>
                  <th className="py-2.5 px-4 text-right">Pendapatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredEvents.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {new Date(c.createdAt).toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold">{c.country || '-'}</td>
                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">
                      {c.device} · {c.os || '-'} · {c.browser || '-'}
                    </td>
                    <td className="py-2.5 px-4 max-w-[180px] truncate text-slate-500">{c.referrer || 'Direct'}</td>
                    <td className="py-2.5 px-4">
                      {c.isValid && !c.isBot ? (
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">VALID</span>
                      ) : (
                        <span className="font-mono font-bold text-red-700 dark:text-red-400">
                          {c.isBot ? 'BOT' : 'INVALID'} {c.fraudReason ? `· ${c.fraudReason}` : ''}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatUsdClean(c.earnedAmount || 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
