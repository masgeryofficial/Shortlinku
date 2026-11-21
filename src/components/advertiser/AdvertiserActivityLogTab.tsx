import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BellRing,
  History,
  Megaphone,
  RefreshCw,
  Search,
  Wallet,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { formatUsdClean } from '../../lib/defaults';
import {
  AdCampaign,
  AdvertiserActivityLog,
  AdvertiserActivityType,
  AdvertiserTopup,
} from '../../types';

interface AdvertiserActivityLogTabProps {
  uid: string;
  campaigns: AdCampaign[];
  topups: AdvertiserTopup[];
}

const FILTER_OPTIONS: { id: 'all' | AdvertiserActivityType; label: string }[] = [
  { id: 'all', label: 'Semua Aktivitas' },
  { id: 'campaign_status', label: 'Status Kampanye' },
  { id: 'topup', label: 'Top Up Saldo' },
  { id: 'balance_deduction', label: 'Pemotongan Saldo' },
  { id: 'threshold', label: 'Alert Threshold' },
];

export function AdvertiserActivityLogTab({
  uid,
  campaigns,
  topups,
}: AdvertiserActivityLogTabProps) {
  const [serverLogs, setServerLogs] = useState<AdvertiserActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<'all' | AdvertiserActivityType>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) return;
      const resp = await fetch('/api/advertiser/activity-logs', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.ok && Array.isArray(data.items)) {
        setServerLogs(data.items);
      }
    } catch {
      // keep existing state on transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs, campaigns.length, topups.length]);

  const combinedLogs = useMemo(() => {
    const existingKeys = new Set(
      serverLogs.map((item) => `${item.type}::${item.relatedId || ''}::${item.status || ''}`)
    );
    const localFallbacks: AdvertiserActivityLog[] = [];

    for (const tp of topups) {
      const key = `topup::${tp.id}::${tp.status}`;
      if (!existingKeys.has(key)) {
        localFallbacks.push({
          id: `local_tp_${tp.id}`,
          uid,
          type: 'topup',
          title: `Top Up ${tp.method.toUpperCase()} (${tp.channel})`,
          description: `Deposit saldo +${formatUsdClean(tp.amountUsd)} · status ${tp.status.replace('_', ' ')}`,
          status: tp.status,
          amountUsd: tp.amountUsd,
          relatedId: tp.id,
          actor: tp.status === 'paid' ? 'admin' : 'user',
          createdAt: tp.updatedAt || tp.createdAt,
        });
      }
    }

    for (const cmp of campaigns) {
      const key = `campaign_status::${cmp.id}::${cmp.status}`;
      if (!existingKeys.has(key)) {
        localFallbacks.push({
          id: `local_cmp_${cmp.id}`,
          uid,
          type: 'campaign_status',
          title: `Kampanye: ${cmp.name}`,
          description: `Status kampanye saat ini: ${cmp.status.replace('_', ' ').toUpperCase()}.`,
          status: cmp.status,
          relatedId: cmp.id,
          actor: 'system',
          createdAt: cmp.updatedAt || cmp.createdAt,
        });
      }
      if ((cmp.spentBudget || 0) > 0) {
        const spentKey = `balance_deduction::${cmp.id}::spent`;
        if (!existingKeys.has(spentKey)) {
          localFallbacks.push({
            id: `local_spent_${cmp.id}`,
            uid,
            type: 'balance_deduction',
            title: `Pengeluaran Kampanye: ${cmp.name}`,
            description: `Total pemakaian anggaran sebesar ${formatUsdClean(cmp.spentBudget)} dari ${formatUsdClean(cmp.totalBudget)}.`,
            status: 'spent',
            amountUsd: -Math.abs(cmp.spentBudget),
            relatedId: cmp.id,
            actor: 'system',
            createdAt: cmp.updatedAt || cmp.createdAt,
          });
        }
      }
    }

    return [...serverLogs, ...localFallbacks].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [serverLogs, campaigns, topups, uid]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return combinedLogs.filter((item) => {
      if (filterType !== 'all' && item.type !== filterType) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        String(item.status || '').toLowerCase().includes(q) ||
        String(item.relatedId || '').toLowerCase().includes(q)
      );
    });
  }, [combinedLogs, filterType, searchQuery]);

  const counts = useMemo(() => {
    return {
      all: combinedLogs.length,
      campaign_status: combinedLogs.filter((x) => x.type === 'campaign_status').length,
      topup: combinedLogs.filter((x) => x.type === 'topup').length,
      balance_deduction: combinedLogs.filter((x) => x.type === 'balance_deduction').length,
      threshold: combinedLogs.filter((x) => x.type === 'threshold').length,
    };
  }, [combinedLogs]);

  return (
    <section
      aria-labelledby="activity-log-heading"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0">
            <History className="w-5 h-5" />
          </div>
          <div>
            <h2
              id="activity-log-heading"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              Log Aktivitas Advertiser
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Riwayat lengkap perubahan status kampanye, transaksi top-up saldo, dan pemotongan saldo iklan Anda.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void fetchLogs()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer self-start sm:self-center"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Muat Ulang</span>
        </button>
      </div>

      {/* Filters & Search */}
      <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/60 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map((opt) => {
            const active = filterType === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterType(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  active
                    ? 'bg-slate-900 dark:bg-blue-700 text-white'
                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                {opt.label}{' '}
                <span className="font-mono opacity-80">({counts[opt.id]})</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari kampanye, ID, atau deskripsi..."
            className="w-full pl-8 pr-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      {/* Activity Feed / Table */}
      {loading && combinedLogs.length === 0 ? (
        <div className="p-6 space-y-3">
          <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
          <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
          <div className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="p-10 text-center space-y-2">
          <History className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            Belum ada catatan aktivitas yang sesuai
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Perubahan status kampanye, transaksi top up, maupun pemotongan saldo iklan akan tercatat otomatis di sini.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Waktu</th>
                <th className="py-3 px-4 font-medium">Kategori</th>
                <th className="py-3 px-4 font-medium">Aktivitas &amp; Detail</th>
                <th className="py-3 px-4 font-medium">Status / Aktor</th>
                <th className="py-3 px-4 text-right font-medium">Nominal (USD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredLogs.map((item) => {
                const isTopup = item.type === 'topup';
                const isDeduction = item.type === 'balance_deduction';
                const isCampaign = item.type === 'campaign_status';
                const Icon = isTopup
                  ? ArrowUpRight
                  : isDeduction
                  ? ArrowDownRight
                  : isCampaign
                  ? Megaphone
                  : BellRing;
                const categoryLabel = isTopup
                  ? 'Top Up'
                  : isDeduction
                  ? 'Pemotongan Saldo'
                  : isCampaign
                  ? 'Status Kampanye'
                  : 'Alert Threshold';
                const categoryColor = isTopup
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : isDeduction
                  ? 'text-red-700 dark:text-red-400'
                  : isCampaign
                  ? 'text-blue-700 dark:text-blue-400'
                  : 'text-amber-700 dark:text-amber-400';

                return (
                  <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {new Date(item.createdAt).toLocaleString('id-ID')}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1.5 font-semibold ${categoryColor}`}>
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{categoryLabel}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900 dark:text-white">{item.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {item.description}
                      </p>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300">
                      <span className="font-mono uppercase text-[11px] font-semibold">
                        {(item.status || 'recorded').replace(/_/g, ' ')}
                      </span>
                      {item.actor && (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">
                          {' '}
                          · {item.actor}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {item.amountUsd !== undefined ? (
                        <span
                          className={`font-bold ${
                            item.amountUsd < 0
                              ? 'text-red-700 dark:text-red-400'
                              : item.type === 'topup'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {item.amountUsd < 0
                            ? `-${formatUsdClean(Math.abs(item.amountUsd))}`
                            : item.type === 'topup'
                            ? `+${formatUsdClean(item.amountUsd)}`
                            : formatUsdClean(item.amountUsd)}
                        </span>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <Wallet className="w-3.5 h-3.5" />
          <span>Menampilkan {filteredLogs.length} dari {combinedLogs.length} peristiwa akun advertiser</span>
        </span>
      </div>
    </section>
  );
}
