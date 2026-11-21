import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Building2,
  CheckCircle2,
  CreditCard,
  Globe,
  Mail,
  MonitorSmartphone,
  QrCode,
  Wallet,
} from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { formatIdr, formatUsdClean, TOPUP_PRESETS_IDR } from '../../lib/defaults';
import {
  AdvertiserLowBalanceAlertConfig,
  AdvertiserTopup,
  SmtpStatusSummary,
  TopupMethod,
} from '../../types';

const QUICK_THRESHOLD_PRESETS_IDR = [50000, 100000, 250000, 500000];

type PaymentCategory = 'qris' | 'ewallet' | 'bank_transfer' | 'paypal';

interface AvailableMethod {
  id: TopupMethod;
  name: string;
  description: string;
  channels: string[];
}

interface QuickTopUpWidgetProps {
  userUid: string;
  currentBalanceUsd: number;
  usdRate: number;
  recipientEmail: string;
  profileThreshold?: number;
  profileAlertEnabled?: boolean;
  availableMethods: AvailableMethod[];
  alertConfig: AdvertiserLowBalanceAlertConfig | null;
  latestTopup?: AdvertiserTopup | null;
  dashboardAlertEnabled?: boolean;
  onDashboardAlertToggle?: (enabled: boolean) => void;
  topupCreating: boolean;
  onQuickTopUp: (amountIdr: number, method: TopupMethod, channel: string) => Promise<void>;
  onOpenFullBilling: () => void;
  onThresholdSaved: (
    cfg: AdvertiserLowBalanceAlertConfig,
    smtpConfigured: boolean,
    smtpStatus?: SmtpStatusSummary | null
  ) => void;
  onProfileRefreshed: () => Promise<void> | void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function QuickTopUpWidget({
  userUid,
  currentBalanceUsd,
  usdRate,
  recipientEmail,
  profileThreshold,
  profileAlertEnabled,
  availableMethods,
  alertConfig,
  latestTopup,
  dashboardAlertEnabled = true,
  onDashboardAlertToggle,
  topupCreating,
  onQuickTopUp,
  onOpenFullBilling,
  onThresholdSaved,
  onProfileRefreshed,
  onNotify,
}: QuickTopUpWidgetProps) {
  const safeRate = Math.max(1000, usdRate || 16000);
  const currentBalanceIdr = Math.round(Math.max(0, currentBalanceUsd) * safeRate);

  // Card B: Quick Top Up Saldo state
  const [selectedIdr, setSelectedIdr] = useState<number>(TOPUP_PRESETS_IDR[1]?.amountIdr || 100000);
  const [customAmountInput, setCustomAmountInput] = useState<string>(
    String(TOPUP_PRESETS_IDR[1]?.amountIdr || 100000)
  );
  const [paymentCategory, setPaymentCategory] = useState<PaymentCategory>('qris');
  const [selectedMethod, setSelectedMethod] = useState<TopupMethod>(
    availableMethods[0]?.id || 'midtrans'
  );
  const [selectedChannel, setSelectedChannel] = useState<string>(
    availableMethods[0]?.channels?.[0] || 'QRIS (All E-Wallet & Mobile Banking)'
  );

  // Card A: Low Balance Threshold state (displayed in IDR, persisted cleanly in USD)
  const initialThresholdUsd = alertConfig?.thresholdUsd ?? profileThreshold ?? 10;
  const [thresholdIdrInput, setThresholdIdrInput] = useState<string>(
    String(Math.max(50000, Math.round(initialThresholdUsd * safeRate)))
  );
  const [alertEnabled, setAlertEnabled] = useState<boolean>(
    alertConfig?.enabled ?? profileAlertEnabled ?? true
  );
  const [emailNotifEnabled, setEmailNotifEnabled] = useState<boolean>(
    alertConfig?.enabled ?? profileAlertEnabled ?? true
  );
  const [localDashNotif, setLocalDashNotif] = useState<boolean>(dashboardAlertEnabled);
  const [savingThreshold, setSavingThreshold] = useState(false);

  useEffect(() => {
    setLocalDashNotif(dashboardAlertEnabled);
  }, [dashboardAlertEnabled]);

  useEffect(() => {
    const resolvedUsd = alertConfig?.thresholdUsd ?? profileThreshold;
    if (typeof resolvedUsd === 'number' && resolvedUsd > 0) {
      setThresholdIdrInput(String(Math.max(16000, Math.round(resolvedUsd * safeRate))));
    }
    if (alertConfig) {
      setAlertEnabled(Boolean(alertConfig.enabled));
      setEmailNotifEnabled(Boolean(alertConfig.enabled));
    } else if (typeof profileAlertEnabled === 'boolean') {
      setAlertEnabled(profileAlertEnabled);
      setEmailNotifEnabled(profileAlertEnabled);
    }
  }, [alertConfig, profileThreshold, profileAlertEnabled, safeRate]);

  // Build categorized channels from real configured availableMethods
  const categoryOptions = useMemo(() => {
    const midtrans = availableMethods.find((m) => m.id === 'midtrans');
    const xendit = availableMethods.find((m) => m.id === 'xendit');
    const bank = availableMethods.find((m) => m.id === 'bank_transfer');
    const paypal = availableMethods.find((m) => m.id === 'paypal');

    const qrisChannels: Array<{ method: TopupMethod; channel: string }> = [];
    const ewalletChannels: Array<{ method: TopupMethod; channel: string }> = [];
    const bankChannels: Array<{ method: TopupMethod; channel: string }> = [];
    const paypalChannels: Array<{ method: TopupMethod; channel: string }> = [];

    if (midtrans) {
      midtrans.channels.forEach((ch) => {
        if (/qris/i.test(ch)) {
          qrisChannels.push({ method: 'midtrans', channel: ch });
        } else {
          bankChannels.push({ method: 'midtrans', channel: ch });
        }
      });
    }
    if (xendit) {
      xendit.channels.forEach((ch) => {
        if (/dana|ovo|shopeepay|gopay|linkaja/i.test(ch)) {
          ewalletChannels.push({ method: 'xendit', channel: ch });
        } else {
          bankChannels.push({ method: 'xendit', channel: ch });
        }
      });
    }
    if (bank) {
      bank.channels.forEach((ch) => {
        bankChannels.push({ method: 'bank_transfer', channel: ch });
      });
    }
    if (paypal) {
      paypal.channels.forEach((ch) => {
        paypalChannels.push({ method: 'paypal', channel: ch });
      });
    }

    return {
      qris: qrisChannels,
      ewallet: ewalletChannels,
      bank_transfer: bankChannels,
      paypal: paypalChannels,
    };
  }, [availableMethods]);

  const hasPaypalCategory = categoryOptions.paypal.length > 0;
  const activeCategoryChannels = categoryOptions[paymentCategory];

  useEffect(() => {
    if (activeCategoryChannels.length === 0) {
      const firstNonEmpty = (['qris', 'ewallet', 'bank_transfer', 'paypal'] as PaymentCategory[]).find(
        (cat) => categoryOptions[cat].length > 0
      );
      if (firstNonEmpty && firstNonEmpty !== paymentCategory) {
        setPaymentCategory(firstNonEmpty);
        return;
      }
    }
    if (activeCategoryChannels.length > 0) {
      const stillValid = activeCategoryChannels.some(
        (opt) => opt.method === selectedMethod && opt.channel === selectedChannel
      );
      if (!stillValid) {
        setSelectedMethod(activeCategoryChannels[0].method);
        setSelectedChannel(activeCategoryChannels[0].channel);
      }
    } else if (availableMethods[0]) {
      setSelectedMethod(availableMethods[0].id);
      setSelectedChannel(availableMethods[0].channels[0] || '');
    }
  }, [activeCategoryChannels, categoryOptions, paymentCategory, availableMethods, selectedMethod, selectedChannel]);

  const numericThresholdIdr = Math.max(0, Number(thresholdIdrInput) || 0);
  const savedThresholdUsd = profileThreshold ?? alertConfig?.thresholdUsd ?? 10;
  const savedThresholdIdr = Math.round(savedThresholdUsd * safeRate);
  const isBelowThreshold = alertEnabled && currentBalanceIdr < savedThresholdIdr;

  const numericCustomIdr = Math.max(0, Number(customAmountInput) || selectedIdr || 0);
  const estimatedUsd = Number((numericCustomIdr / safeRate).toFixed(4));

  const handleSelectPresetIdr = (amount: number) => {
    setSelectedIdr(amount);
    setCustomAmountInput(String(amount));
  };

  const handleThresholdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const minIdr = Math.max(16000, Math.round(safeRate));
    if (!Number.isFinite(numericThresholdIdr) || numericThresholdIdr < minIdr) {
      onNotify('error', `Ambang batas saldo minimal adalah ${formatIdr(minIdr)}.`);
      return;
    }

    const cleanEmail = String(alertConfig?.recipientEmail || recipientEmail || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      onNotify('error', 'Email akun tidak valid untuk pengiriman peringatan.');
      return;
    }

    setSavingThreshold(true);
    try {
      const computedUsd = Number((numericThresholdIdr / safeRate).toFixed(2));
      const effectiveEmailTrigger = Boolean(alertEnabled && emailNotifEnabled);

      await updateDoc(doc(db, 'users', userUid), {
        lowBalanceThreshold: computedUsd,
        lowBalanceAlertEnabled: Boolean(alertEnabled),
        updatedAt: new Date().toISOString(),
      });

      onDashboardAlertToggle?.(Boolean(alertEnabled && localDashNotif));

      const idToken = await auth.currentUser?.getIdToken();
      if (idToken) {
        const resp = await fetch('/api/advertiser/low-balance-alert', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            enabled: effectiveEmailTrigger,
            thresholdUsd: computedUsd,
            recipientEmail: cleanEmail,
            cooldownHours: alertConfig?.cooldownHours ?? 24,
            currentBalanceUsd,
          }),
        });
        const data = await resp.json().catch(() => null);
        if (resp.ok && data?.ok) {
          onThresholdSaved(data.config, Boolean(data.smtpConfigured), data.smtpStatus || null);
        }
      }

      await onProfileRefreshed();
      onNotify(
        'success',
        alertEnabled
          ? `Pengaturan Low Balance Threshold disimpan (${formatIdr(numericThresholdIdr)}).`
          : 'Peringatan Low Balance Threshold dinonaktifkan.'
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan pengaturan threshold saldo.');
    } finally {
      setSavingThreshold(false);
    }
  };

  const renderLatestTopupStatus = (tp?: AdvertiserTopup | null) => {
    if (!tp) return null;
    const statusMap: Record<AdvertiserTopup['status'], { label: string; cls: string }> = {
      paid: {
        label: 'Lunas',
        cls: 'text-[#16B879] dark:text-emerald-400',
      },
      awaiting_verification: {
        label: 'Menunggu Verifikasi',
        cls: 'text-[#F59E0B] dark:text-amber-400',
      },
      pending: {
        label: 'Menunggu Pembayaran',
        cls: 'text-[#1769FF] dark:text-blue-400',
      },
      rejected: {
        label: 'Ditolak',
        cls: 'text-[#EF4444] dark:text-red-400',
      },
    };
    const meta = statusMap[tp.status] || statusMap.pending;
    return (
      <span className={`font-semibold ${meta.cls}`}>
        Status Terakhir: {meta.label} ({formatIdr(tp.amountIdr)})
      </span>
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
      {/* CARD A: Low Balance Threshold (Independent Card) */}
      <section
        aria-label="Low Balance Threshold"
        className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-[0_2px_12px_rgba(20,38,75,0.04)] flex flex-col justify-between space-y-4"
      >
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#F59E0B]/10 text-[#F59E0B] dark:text-amber-400 flex items-center justify-center shrink-0">
                <BellRing className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#14264B] dark:text-white">
                  Low Balance Threshold
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Peringatan otomatis saat saldo iklan menipis.
                </p>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer select-none shrink-0 pt-1">
              <input
                type="checkbox"
                checked={alertEnabled}
                onChange={(e) => setAlertEnabled(e.target.checked)}
                aria-label="Aktifkan Low Balance Threshold"
                className="sr-only peer"
              />
              <span className="relative w-10 h-5 bg-slate-200 dark:bg-slate-700 rounded-full peer peer-checked:bg-[#1769FF] transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:bg-white after:rounded-full after:transition-transform peer-checked:after:translate-x-5" />
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {alertEnabled ? 'Aktif' : 'Nonaktif'}
              </span>
            </label>
          </div>

          {/* Low balance warning banner inside Card A if currently below threshold */}
          {isBelowThreshold ? (
            <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/25 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#EF4444] dark:text-red-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Saldo Iklan di Bawah Batas Minimum</p>
                <p className="text-[11px] opacity-90 mt-0.5 font-mono tabular-nums">
                  Saat ini {formatIdr(currentBalanceIdr)} &lt; Batas {formatIdr(savedThresholdIdr)}
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-[#16B879]/10 border border-[#16B879]/25 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#16B879] dark:text-emerald-300">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{alertEnabled ? 'Status Saldo Aman' : 'Pemantauan Dijeda'}</span>
              </span>
              <span className="font-mono font-bold tabular-nums">
                {formatIdr(savedThresholdIdr)}
              </span>
            </div>
          )}

          <form onSubmit={handleThresholdSubmit} className="space-y-3.5">
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Batas Minimum Saldo (IDR)
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {QUICK_THRESHOLD_PRESETS_IDR.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setThresholdIdrInput(String(preset))}
                    className={`py-1.5 px-2 rounded-lg border text-[11px] font-mono font-semibold tabular-nums cursor-pointer transition-colors ${
                      numericThresholdIdr === preset
                        ? 'border-[#1769FF] bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {(preset / 1000).toLocaleString('id-ID')}rb
                  </button>
                ))}
              </div>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-slate-500 dark:text-slate-400">
                  Rp
                </span>
                <input
                  type="number"
                  min={16000}
                  step={5000}
                  required
                  aria-label="Batas minimum saldo dalam Rupiah"
                  value={thresholdIdrInput}
                  onChange={(e) => setThresholdIdrInput(e.target.value)}
                  className="w-full pl-10 pr-14 py-2.5 border border-slate-200 dark:border-slate-700 bg-[#F7F9FE] dark:bg-slate-800 text-[#14264B] dark:text-white rounded-xl text-sm font-mono font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1769FF]"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400">
                  ~{formatUsdClean(numericThresholdIdr / safeRate)}
                </span>
              </div>
            </div>

            {/* Email & Dashboard Notification Toggles */}
            <div className="grid grid-cols-2 gap-2.5 pt-0.5">
              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#F7F9FE] dark:bg-slate-800/60 cursor-pointer">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  <Mail className="w-3.5 h-3.5 text-[#1769FF]" />
                  <span>Notif Email</span>
                </span>
                <input
                  type="checkbox"
                  checked={emailNotifEnabled}
                  disabled={!alertEnabled}
                  onChange={(e) => setEmailNotifEnabled(e.target.checked)}
                  className="accent-[#1769FF] w-4 h-4 rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#F7F9FE] dark:bg-slate-800/60 cursor-pointer">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  <MonitorSmartphone className="w-3.5 h-3.5 text-[#16B879]" />
                  <span>Notif Dashboard</span>
                </span>
                <input
                  type="checkbox"
                  checked={localDashNotif}
                  disabled={!alertEnabled}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setLocalDashNotif(next);
                    onDashboardAlertToggle?.(next);
                  }}
                  className="accent-[#1769FF] w-4 h-4 rounded cursor-pointer"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={savingThreshold}
              className="w-full py-2.5 px-4 bg-[#14264B] hover:bg-[#1D3566] dark:bg-[#1769FF] dark:hover:bg-[#1255CC] disabled:opacity-60 text-white text-xs font-bold rounded-xl cursor-pointer transition-colors"
            >
              {savingThreshold ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
          </form>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-3">
          <span className="truncate">
            Tujuan Email: {alertConfig?.recipientEmail || recipientEmail || '-'}
          </span>
          <span className="font-mono font-semibold tabular-nums shrink-0 text-[#14264B] dark:text-slate-200">
            Aktif: {formatIdr(savedThresholdIdr)}
          </span>
        </div>
      </section>

      {/* CARD B: Quick Top Up Saldo (Independent Card) */}
      <section
        aria-label="Quick Top Up Saldo"
        className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-[0_2px_12px_rgba(20,38,75,0.04)] flex flex-col justify-between space-y-4"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-400 flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#14264B] dark:text-white">
                  Quick Top Up Saldo
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Isi saldo iklan instan dalam Rupiah via QRIS, E-Wallet, atau Transfer Bank.
                </p>
              </div>
            </div>

            <div className="text-right">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Saldo Iklan Saat Ini</p>
              <p className="text-lg font-extrabold font-mono tabular-nums text-[#14264B] dark:text-white">
                {formatIdr(currentBalanceIdr)}
              </p>
            </div>
          </div>

          {/* Preset Nominal Buttons: Rp50.000 .. Rp1.000.000 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Pilih Nominal Top Up
              </label>
              <button
                type="button"
                onClick={onOpenFullBilling}
                className="text-[11px] font-semibold text-[#1769FF] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Riwayat &amp; Invoice Lengkap →
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {TOPUP_PRESETS_IDR.map((preset) => {
                const active = numericCustomIdr === preset.amountIdr;
                return (
                  <button
                    key={preset.amountIdr}
                    type="button"
                    onClick={() => handleSelectPresetIdr(preset.amountIdr)}
                    className={`px-2.5 py-2.5 rounded-xl border text-xs font-bold font-mono tabular-nums cursor-pointer transition-all ${
                      active
                        ? 'border-[#1769FF] bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-300 shadow-xs'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Amount Input (IDR) & Method Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
            <div className="sm:col-span-5 space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Nominal Custom (IDR)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-slate-500 dark:text-slate-400">
                  Rp
                </span>
                <input
                  type="number"
                  min={50000}
                  step={5000}
                  aria-label="Nominal Custom Top Up dalam IDR"
                  value={customAmountInput}
                  onChange={(e) => {
                    setCustomAmountInput(e.target.value);
                    const val = Number(e.target.value);
                    if (Number.isFinite(val)) setSelectedIdr(val);
                  }}
                  className="w-full pl-10 pr-3 py-2.5 border border-slate-200 dark:border-slate-700 bg-[#F7F9FE] dark:bg-slate-800 text-[#14264B] dark:text-white rounded-xl text-sm font-mono font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1769FF]"
                />
              </div>
              <p className="text-[11px] font-mono tabular-nums text-[#16B879] dark:text-emerald-400">
                Estimasi kredit: +{formatUsdClean(estimatedUsd)} USD
              </p>
            </div>

            <div className="sm:col-span-7 space-y-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Metode Pembayaran
              </label>
              <div className={`grid gap-2 ${hasPaypalCategory ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
                <button
                  type="button"
                  disabled={categoryOptions.qris.length === 0}
                  onClick={() => setPaymentCategory('qris')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-semibold cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                    paymentCategory === 'qris'
                      ? 'border-[#1769FF] bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span>QRIS</span>
                </button>
                <button
                  type="button"
                  disabled={categoryOptions.ewallet.length === 0}
                  onClick={() => setPaymentCategory('ewallet')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-semibold cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                    paymentCategory === 'ewallet'
                      ? 'border-[#1769FF] bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <CreditCard className="w-3.5 h-3.5 shrink-0" />
                  <span>E-Wallet</span>
                </button>
                <button
                  type="button"
                  disabled={categoryOptions.bank_transfer.length === 0}
                  onClick={() => setPaymentCategory('bank_transfer')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-semibold cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                    paymentCategory === 'bank_transfer'
                      ? 'border-[#1769FF] bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Bank</span>
                </button>
                {hasPaypalCategory && (
                  <button
                    type="button"
                    onClick={() => setPaymentCategory('paypal')}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                      paymentCategory === 'paypal'
                        ? 'border-[#1769FF] bg-[#1769FF]/10 text-[#1769FF] dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0" />
                    <span>PayPal</span>
                  </button>
                )}
              </div>

              <select
                aria-label="Pilih Kanal Pembayaran"
                value={`${selectedMethod}::${selectedChannel}`}
                onChange={(e) => {
                  const [m, ...rest] = e.target.value.split('::');
                  setSelectedMethod(m as TopupMethod);
                  setSelectedChannel(rest.join('::'));
                }}
                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-[#F7F9FE] dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#1769FF]"
              >
                {(activeCategoryChannels.length > 0
                  ? activeCategoryChannels
                  : availableMethods.flatMap((m) =>
                      m.channels.map((ch) => ({ method: m.id, channel: ch }))
                    )
                ).map((opt) => (
                  <option
                    key={`${opt.method}::${opt.channel}`}
                    value={`${opt.method}::${opt.channel}`}
                  >
                    {opt.channel}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="space-y-3 pt-1">
          <button
            type="button"
            disabled={topupCreating}
            onClick={() => void onQuickTopUp(numericCustomIdr, selectedMethod, selectedChannel)}
            className="w-full py-2.5 px-4 bg-[#1769FF] hover:bg-[#1255CC] disabled:opacity-60 text-white text-xs sm:text-sm font-bold rounded-xl shadow-[0_6px_18px_rgba(23,105,255,0.25)] cursor-pointer transition-all flex items-center justify-center gap-2"
          >
            <Wallet className="w-4 h-4" />
            <span>
              {topupCreating
                ? 'Membuat Invoice Pembayaran...'
                : `Lanjutkan Pembayaran (${formatIdr(numericCustomIdr)})`}
            </span>
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2.5">
            <span>Minimal Top Up: Rp 50.000</span>
            {renderLatestTopupStatus(latestTopup) || (
              <span>Pembayaran otomatis terverifikasi ke saldo iklan</span>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
