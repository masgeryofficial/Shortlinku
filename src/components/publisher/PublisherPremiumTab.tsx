import React, { useCallback, useEffect, useState } from 'react';
import { Check, Crown } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { useCurrency } from '../../context/CurrencyContext';
import { PremiumPlan, UserProfile } from '../../types';

interface PublisherPremiumTabProps {
  roleContext: 'publisher' | 'advertiser';
  profile: UserProfile;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function PublisherPremiumTab({
  roleContext,
  profile,
  onRefresh,
  onNotify,
}: PublisherPremiumTabProps) {
  const { formatMoney } = useCurrency();
  const [plans, setPlans] = useState<PremiumPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [subscribingId, setSubscribingId] = useState<string | null>(null);

  const loadPlans = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/public/premium-plans');
      if (resp.ok) {
        const data = await resp.json();
        const items: PremiumPlan[] = Array.isArray(data?.items) ? data.items : [];
        setPlans(items.filter((p) => p.targetRole === roleContext && p.enabled !== false));
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [roleContext]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const handleSubscribe = async (plan: PremiumPlan) => {
    if (!auth.currentUser) return;
    setSubscribingId(plan.id);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/premium/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          planId: plan.id,
          walletSource: roleContext,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'Gagal berlangganan paket Premium.');
      await onRefresh();
      onNotify('success', `Paket ${plan.name} berhasil diaktifkan hingga ${new Date(data.expiresAt).toLocaleDateString('id-ID')}.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengaktifkan paket.');
    } finally {
      setSubscribingId(null);
    }
  };

  const hasActivePremium =
    Boolean(profile.premiumExpiresAt) && new Date(profile.premiumExpiresAt!).getTime() > Date.now();
  const walletBalance =
    roleContext === 'advertiser' ? Number(profile.advertiserBalance || 0) : Number(profile.availableBalance || 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          Paket Premium Membership ({roleContext === 'publisher' ? 'Publisher' : 'Advertiser'})
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Tingkatkan bagi hasil monetisasi, prioritas lelang iklan Ad Exchange, dan dukungan prioritas langsung menggunakan saldo akun Anda.
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center justify-center">
            <Crown className="w-5 h-5 text-amber-600 dark:text-amber-400" />
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Status Keanggotaan Saat Ini</p>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {hasActivePremium
                ? `${profile.premiumPlanName || 'Premium Aktif'} (Berlaku s/d ${new Date(profile.premiumExpiresAt!).toLocaleDateString('id-ID')})`
                : 'Akun Reguler (Standar)'}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Saldo {roleContext === 'advertiser' ? 'Iklan Tersedia' : 'Publisher Tersedia'}
          </p>
          <p className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMoney(walletBalance)}
          </p>
        </div>
      </div>

      {loading ? (
        <p className="text-xs text-slate-500">Memuat paket premium...</p>
      ) : plans.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs text-slate-500">
          Belum ada paket premium tersedia untuk {roleContext}.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {plans.map((p) => (
            <div
              key={p.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between space-y-5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">{p.name}</h2>
                  <span className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400">
                    {p.durationDays} Hari
                  </span>
                </div>
                <p className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                  {formatMoney(p.priceUsd)}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">{p.description}</p>
                <ul className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200">
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                disabled={subscribingId === p.id || walletBalance < p.priceUsd}
                onClick={() => void handleSubscribe(p)}
                className="w-full py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                {subscribingId === p.id
                  ? 'Memproses...'
                  : walletBalance < p.priceUsd
                  ? 'Saldo Belum Mencukupi'
                  : 'Aktifkan Sekarang'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
