import React, { useEffect, useState } from 'react';
import { Trophy, Users, TrendingUp, RefreshCw } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { useAuth } from '../../context/AuthContext';
import { useCurrency } from '../../context/CurrencyContext';

interface LeaderboardEntry {
  uid: string;
  displayName: string;
  referralCount: number;
  referralEarningsUsd: number;
  country: string;
  isCurrentUser: boolean;
  latestReferralAt: string;
}

interface TrendPoint {
  date: string;
  label: string;
  referrals: number;
}

export function TopReferrersCard() {
  const { firebaseUser } = useAuth();
  const { formatMoney } = useCurrency();
  const [loading, setLoading] = useState(true);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [totalReferredUsers, setTotalReferredUsers] = useState(0);

  const loadTopReferrers = async () => {
    if (!firebaseUser) return;
    setLoading(true);
    try {
      const token = await firebaseUser.getIdToken();
      const resp = await fetch('/api/publisher/top-referrers', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) throw new Error('Gagal memuat leaderboard referral');
      const data = await resp.json();
      setLeaderboard(Array.isArray(data.leaderboard) ? data.leaderboard : []);
      setTrend(Array.isArray(data.trend30Days) ? data.trend30Days : []);
      setTotalReferredUsers(Number(data.totalReferredUsers || 0));
    } catch {
      setLeaderboard([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTopReferrers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser]);

  return (
    <div className="space-y-5">
      {/* 30-Day Referral Growth Chart */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-blue-600" />
              <span>Tren Pertumbuhan Referral (30 Hari Terakhir)</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Total pendaftaran jaringan referral aktif di platform:{' '}
              <strong className="text-slate-800 dark:text-slate-200 tabular-nums">{totalReferredUsers}</strong> pengguna
            </p>
          </div>
          <button
            type="button"
            onClick={loadTopReferrers}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Perbarui</span>
          </button>
        </div>

        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={trend} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id="refGrowthGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563EB" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#2563EB" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" opacity={0.45} />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={4} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip
                contentStyle={{
                  fontSize: '12px',
                  borderRadius: '10px',
                  borderColor: '#CBD5E1',
                }}
                formatter={(val: any) => [`${val} pengguna baru`, 'Referral']}
              />
              <Area
                type="monotone"
                dataKey="referrals"
                stroke="#2563EB"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#refGrowthGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Real-time Top Referrers Leaderboard */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-500" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Leaderboard Top Referrers (Real-Time Firestore)
            </h3>
          </div>
          <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
            <Users className="w-3.5 h-3.5" />
            <span className="tabular-nums">{leaderboard.length} Publisher Teratas</span>
          </span>
        </div>

        {loading ? (
          <div className="p-5 space-y-2.5 animate-pulse">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800/70" />
            ))}
          </div>
        ) : leaderboard.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada data referral berhasil yang tercatat. Bagikan link referral Anda untuk memimpin peringkat!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
                  <th className="px-4 py-3 text-left font-semibold">Peringkat</th>
                  <th className="px-4 py-3 text-left font-semibold">Publisher</th>
                  <th className="px-4 py-3 text-left font-semibold">Negara</th>
                  <th className="px-4 py-3 text-right font-semibold">Total Referral</th>
                  <th className="px-4 py-3 text-right font-semibold">Komisi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                {leaderboard.map((item, idx) => (
                  <tr
                    key={item.uid}
                    className={
                      item.isCurrentUser
                        ? 'bg-blue-50/60 dark:bg-blue-950/30 font-semibold'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="px-4 py-3 font-mono font-bold text-slate-700 dark:text-slate-200">
                      #{idx + 1}
                    </td>
                    <td className="px-4 py-3 text-slate-900 dark:text-white">
                      {item.displayName}{' '}
                      {item.isCurrentUser && (
                        <span className="ml-1.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                          (Anda)
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-500 dark:text-slate-400">{item.country}</td>
                    <td className="px-4 py-3 text-right font-bold text-slate-900 dark:text-white">
                      {item.referralCount}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatMoney(item.referralEarningsUsd)}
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
}
