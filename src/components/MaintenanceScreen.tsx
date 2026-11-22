import React, { useEffect, useState } from 'react';
import { Wrench, Clock, ShieldCheck, Mail, LogOut, RefreshCw } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { PlatformSettings } from '../types';

interface MaintenanceScreenProps {
  settings: PlatformSettings;
  kickNotice?: string | null;
  onAdminLogin: () => void;
  onRefreshStatus: () => void;
}

function formatDurationLeft(msLeft: number): { hours: string; minutes: string; seconds: string; expired: boolean } {
  if (msLeft <= 0) {
    return { hours: '00', minutes: '00', seconds: '00', expired: true };
  }
  const totalSec = Math.floor(msLeft / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return {
    hours: String(h).padStart(2, '0'),
    minutes: String(m).padStart(2, '0'),
    seconds: String(s).padStart(2, '0'),
    expired: false,
  };
}

export function MaintenanceScreen({
  settings,
  kickNotice,
  onAdminLogin,
  onRefreshStatus,
}: MaintenanceScreenProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const endsAtMs = settings.maintenanceEndsAt ? new Date(settings.maintenanceEndsAt).getTime() : 0;
  const durationMinutes = Number(settings.maintenanceDurationMinutes || 60);
  const msLeft = endsAtMs > 0 ? endsAtMs - nowMs : 0;
  const timeLeft = formatDurationLeft(msLeft);

  return (
    <div className="sl-app-shell min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="sl-navbar bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <BrandMark />
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onRefreshStatus}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Cek Status Situs</span>
            </button>
            <button
              type="button"
              onClick={onAdminLogin}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 text-white rounded-lg text-xs font-semibold cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Login Admin</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="max-w-xl w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-10 space-y-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-amber-100 dark:bg-amber-950/70 border border-amber-200 dark:border-amber-800 flex items-center justify-center shrink-0">
              <Wrench className="w-6 h-6 text-amber-700 dark:text-amber-400" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-mono font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Maintenance Mode · Pemeliharaan Sistem
              </p>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                {settings.siteName || 'Shortlinku'} Sedang Dalam Perbaikan
              </h1>
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-4 sm:p-5 space-y-2">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
              Pemberitahuan Resmi Administrator
            </p>
            <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
              {settings.maintenanceMessage ||
                'Situs sedang dalam pemeliharaan dan peningkatan infrastruktur. Silakan kembali beberapa saat lagi.'}
            </p>
          </div>

          {/* Countdown Duration Box */}
          <div className="border border-blue-200 dark:border-blue-900/70 bg-blue-50/70 dark:bg-blue-950/40 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-blue-900 dark:text-blue-300">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-4 h-4" />
                Estimasi Durasi Perbaikan ({durationMinutes} Menit)
              </span>
              {endsAtMs > 0 && (
                <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400">
                  Selesai: {new Date(endsAtMs).toLocaleString('id-ID')}
                </span>
              )}
            </div>

            {endsAtMs > 0 && !timeLeft.expired ? (
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded-lg py-3">
                  <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                    {timeLeft.hours}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Jam</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded-lg py-3">
                  <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                    {timeLeft.minutes}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Menit</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded-lg py-3">
                  <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-blue-700 dark:text-blue-400">
                    {timeLeft.seconds}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Detik</p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-blue-900 dark:text-blue-200">
                Tim teknis sedang menyelesaikan proses pemeliharaan dan pengujian akhir. Klik <strong>Cek Status Situs</strong> untuk memuat ulang.
              </p>
            )}
          </div>

          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-950 dark:text-amber-200">
            <LogOut className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">Sesi Publisher &amp; Advertiser Dikeluarkan Otomatis</p>
              <p className="leading-relaxed">
                {kickNotice ||
                  'Untuk melindungi saldo, analitik klik, dan data kampanye Anda selama pemeliharaan berlangsung, seluruh akun Publisher dan Advertiser dikeluarkan secara otomatis hingga Maintenance berakhir.'}
              </p>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5" />
              Support: <strong className="text-slate-700 dark:text-slate-200">{settings.contactEmail || 'support@shortlinku.app'}</strong>
            </span>
            <span>Pengunjung, Publisher &amp; Advertiser harap menunggu</span>
          </div>
        </div>
      </main>
    </div>
  );
}
