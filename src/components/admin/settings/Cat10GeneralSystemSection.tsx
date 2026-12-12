import React, { useEffect, useState } from 'react';
import {
  Activity,
  Download,
  Globe,
  History,
  Power,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import { generateId } from '../../../lib/defaults';
import { SystemHealthSnapshot } from '../../../types';
import { AdminNeonAuditSection } from '../AdminNeonAuditSection';
import { AdminFirestoreBackupSection } from '../AdminFirestoreBackupSection';
import { Cat10Props } from './settingsTypes';

interface Props extends Cat10Props {
  activeSubTab: string;
}

export function Cat10GeneralSystemSection({
  activeSubTab,
  formSettings,
  setFormSettings,
  persistSettings,
  getAdminAuthHeaders,
  onRefresh,
  onNotify,
  onRunServerAction,
  onExportBackup,
  auditLogs,
}: Props) {
  const [saving, setSaving] = useState(false);
  const [health, setHealth] = useState<SystemHealthSnapshot | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);

  const loadHealth = async () => {
    setHealthLoading(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/system/health', { headers });
      if (resp.ok) setHealth(await resp.json());
    } catch {
      // ignore
    } finally {
      setHealthLoading(false);
    }
  };

  useEffect(() => {
    if (activeSubTab === 'health_cache') {
      void loadHealth();
    }
  }, [activeSubTab]);

  const handleSaveGeneral = async () => {
    setSaving(true);
    try {
      const saved = await persistSettings(
        formSettings,
        'GENERAL_SETTINGS_UPDATED',
        `lang=${formSettings.defaultLanguage || 'id'} tz=${formSettings.timezone || 'Asia/Jakarta'} cur=${formSettings.defaultCurrency || 'IDR'}`
      );
      if (saved) {
        await onRefresh();
        onNotify('success', 'Pengaturan lokal, zona waktu, format & preferensi umum berhasil disimpan.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan pengaturan umum.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/system/cache-clear', { method: 'POST', headers });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(data?.error || 'Gagal membersihkan cache server.');
      await onRefresh();
      onNotify('success', 'Cache live pengaturan, tema & template berhasil disegarkan.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal membersihkan cache.');
    } finally {
      setClearingCache(false);
    }
  };

  if (activeSubTab === 'health_cache') {
    return (
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-600" />
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">System Health Monitor (Probe Nyata)</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Memeriksa koneksi Neon PostgreSQL, latensi kueri, SMTP, kesiapan Payment Gateway, &amp; server Node.js.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={clearingCache}
                onClick={() => void handleClearCache()}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 dark:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{clearingCache ? 'Membersihkan...' : 'Clear Server Cache'}</span>
              </button>
              <button
                type="button"
                disabled={healthLoading}
                onClick={() => void loadHealth()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${healthLoading ? 'animate-spin' : ''}`} />
                <span>Probe Ulang</span>
              </button>
            </div>
          </div>

          {health ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500">App Runtime</p>
                <p className="font-bold text-emerald-700 dark:text-emerald-400 mt-1">{health.app.status.toUpperCase()}</p>
                <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                  Up {health.app.uptimeSeconds}s · {health.app.memoryMb} MB · {health.app.nodeVersion}
                </p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500">Neon PostgreSQL</p>
                <p className={`font-bold mt-1 ${health.database.status === 'healthy' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
                  {health.database.status.toUpperCase()} ({health.database.latencyMs} ms)
                </p>
                <p className="text-[11px] font-mono text-slate-500 mt-0.5">{health.database.tableCount} tabel aktif</p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500">Email &amp; SMTP</p>
                <p className={`font-bold mt-1 ${health.smtp.status === 'error' ? 'text-red-600' : 'text-blue-700 dark:text-blue-400'}`}>
                  {health.smtp.status}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">{health.smtp.detail}</p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500">Ad Server (24j)</p>
                <p className="font-bold text-slate-900 dark:text-white mt-1">
                  Fill {health.ads.fillRatePct}% ({health.ads.totalRequests24h} req)
                </p>
                <p className="text-[11px] font-mono text-slate-500 mt-0.5">/ads.js {health.ads.scriptVersion}</p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">Memeriksa kesehatan layanan sistem...</p>
          )}
        </div>

        <AdminNeonAuditSection getAdminAuthHeaders={getAdminAuthHeaders} onNotify={onNotify} />
        <AdminFirestoreBackupSection getAdminAuthHeaders={getAdminAuthHeaders} onNotify={onNotify} />
      </div>
    );
  }

  if (activeSubTab === 'maintenance_backup') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Power className="w-4 h-4 text-red-600" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Maintenance Mode &amp; Ekspor Backup</h3>
          </div>
          <span
            className={`text-[11px] font-mono font-bold uppercase ${
              formSettings.maintenanceMode ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {formSettings.maintenanceMode ? 'Maintenance Aktif' : 'Situs Normal'}
          </span>
        </div>

        <div className="p-4 border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 rounded-xl space-y-3.5">
          <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
            <div>
              <p className="font-bold text-slate-900 dark:text-white">Aktifkan Maintenance Mode</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Menampilkan pemberitahuan &amp; hitung mundur perbaikan bagi Pengunjung, Publisher &amp; Advertiser.
              </p>
            </div>
            <input
              type="checkbox"
              checked={Boolean(formSettings.maintenanceMode)}
              onChange={(e) => setFormSettings({ ...formSettings, maintenanceMode: e.target.checked })}
              className="w-4 h-4 shrink-0"
            />
          </label>

          <textarea
            rows={2}
            value={formSettings.maintenanceMessage ?? ''}
            onChange={(e) => setFormSettings({ ...formSettings, maintenanceMessage: e.target.value })}
            placeholder="Pesan maintenance untuk pengguna..."
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
          />

          <div className="flex flex-wrap items-center gap-2">
            {[15, 30, 60, 120, 240].map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => setFormSettings({ ...formSettings, maintenanceDurationMinutes: mins })}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                  Number(formSettings.maintenanceDurationMinutes || 60) === mins
                    ? 'bg-slate-900 dark:bg-blue-700 text-white'
                    : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700'
                }`}
              >
                {mins >= 60 ? `${mins / 60} Jam` : `${mins} Menit`}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={async () => {
              const nowMs = Date.now();
              const mins = Math.max(1, Number(formSettings.maintenanceDurationMinutes || 60));
              const active = Boolean(formSettings.maintenanceMode);
              const next = {
                ...formSettings,
                maintenanceMode: active,
                maintenanceDurationMinutes: mins,
                maintenanceStartedAt: active ? new Date(nowMs).toISOString() : '',
                maintenanceEndsAt: active ? new Date(nowMs + mins * 60000).toISOString() : '',
              };
              setFormSettings(next);
              const saved = await persistSettings(next, 'MAINTENANCE_MODE_TOGGLE', `active=${active} duration=${mins}m`);
              if (saved) {
                if (active) {
                  await onRunServerAction?.('send_notification', {
                    id: generateId('ntf'),
                    userId: 'all',
                    type: 'maintenance',
                    title: `Pemberitahuan Maintenance (${mins} Menit)`,
                    message: next.maintenanceMessage || `Situs dalam perbaikan selama ${mins} menit.`,
                    createdAt: new Date(nowMs).toISOString(),
                  }).catch(() => false);
                }
                await onRefresh();
                onNotify('info', active ? `Maintenance Mode AKTIF (${mins} menit).` : 'Maintenance Mode DINONAKTIFKAN.');
              }
            }}
            className={`w-full py-2 px-4 rounded-lg text-xs font-semibold text-white cursor-pointer ${
              formSettings.maintenanceMode ? 'bg-red-700 hover:bg-red-800' : 'bg-blue-700 hover:bg-blue-800'
            }`}
          >
            {formSettings.maintenanceMode ? 'Terapkan & Aktifkan Maintenance' : 'Simpan Status Normal'}
          </button>
        </div>

        <button
          type="button"
          onClick={onExportBackup}
          className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold rounded-lg cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Ekspor Backup Konfigurasi &amp; Data (JSON)</span>
        </button>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
          <AdminFirestoreBackupSection getAdminAuthHeaders={getAdminAuthHeaders} onNotify={onNotify} />
        </div>
      </div>
    );
  }

  if (activeSubTab === 'audit_logs') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <History className="w-4 h-4 text-slate-700 dark:text-slate-300" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">System Audit Logs ({auditLogs.length})</h3>
        </div>
        <div className="max-h-96 overflow-x-auto overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
                <th className="py-2.5 px-4">Waktu</th>
                <th className="py-2.5 px-4">Aktor</th>
                <th className="py-2.5 px-4">Aksi</th>
                <th className="py-2.5 px-4">Target</th>
                <th className="py-2.5 px-4">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
              {auditLogs.slice(0, 60).map((a) => (
                <tr key={a.id}>
                  <td className="py-2 px-4 text-slate-500 whitespace-nowrap">{new Date(a.createdAt).toLocaleString('id-ID')}</td>
                  <td className="py-2 px-4">{a.actorId.slice(0, 12)}</td>
                  <td className="py-2 px-4 font-semibold">{a.action}</td>
                  <td className="py-2 px-4">{a.targetType}:{a.targetId.slice(0, 10)}</td>
                  <td className="py-2 px-4 font-sans text-slate-600 dark:text-slate-400">{a.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // activeSubTab === 'localization'
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex items-start gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
        <Globe className="w-4 h-4 text-blue-700 dark:text-blue-400 mt-0.5" />
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Bahasa, Zona Waktu, Format Angka, Mata Uang &amp; Preferensi Sistem
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Mengatur standar format tampilan aplikasi, mata uang utama, serta ukuran tabel halaman default.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-medium mb-1">Bahasa Default</label>
          <select
            value={formSettings.defaultLanguage ?? 'id'}
            onChange={(e) => setFormSettings({ ...formSettings, defaultLanguage: e.target.value as 'id' | 'en' })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
          >
            <option value="id">Bahasa Indonesia (ID)</option>
            <option value="en">English (EN)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Zona Waktu (Timezone)</label>
          <select
            value={formSettings.timezone ?? 'Asia/Jakarta'}
            onChange={(e) => setFormSettings({ ...formSettings, timezone: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          >
            <option value="Asia/Jakarta">Asia/Jakarta (WIB UTC+7)</option>
            <option value="Asia/Makassar">Asia/Makassar (WITA UTC+8)</option>
            <option value="Asia/Jayapura">Asia/Jayapura (WIT UTC+9)</option>
            <option value="Asia/Singapore">Asia/Singapore (SGT UTC+8)</option>
            <option value="UTC">UTC</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Mata Uang Tampilan Default</label>
          <select
            value={formSettings.defaultCurrency ?? 'IDR'}
            onChange={(e) => setFormSettings({ ...formSettings, defaultCurrency: e.target.value as any })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          >
            <option value="IDR">IDR (Rupiah Indonesia)</option>
            <option value="USD">USD (US Dollar)</option>
            <option value="EUR">EUR (Euro)</option>
            <option value="GBP">GBP (British Pound)</option>
            <option value="SGD">SGD (Singapore Dollar)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Format Tanggal</label>
          <select
            value={formSettings.dateFormat ?? 'dd MMM yyyy'}
            onChange={(e) =>
              setFormSettings({
                ...formSettings,
                dateFormat: e.target.value as 'dd/MM/yyyy' | 'yyyy-MM-dd' | 'dd MMM yyyy',
              })
            }
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          >
            <option value="dd/MM/yyyy">dd/MM/yyyy</option>
            <option value="yyyy-MM-dd">yyyy-MM-dd</option>
            <option value="dd MMM yyyy">dd MMM yyyy</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Format Angka</label>
          <select
            value={formSettings.numberFormat ?? 'id-ID'}
            onChange={(e) => setFormSettings({ ...formSettings, numberFormat: e.target.value as 'id-ID' | 'en-US' })}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          >
            <option value="id-ID">Indonesia (1.250,50)</option>
            <option value="en-US">International (1,250.50)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Baris Tabel Default</label>
          <select
            value={formSettings.defaultPaginationSize ?? 20}
            onChange={(e) =>
              setFormSettings({
                ...formSettings,
                defaultPaginationSize: Number(e.target.value) as 10 | 20 | 50 | 100,
              })
            }
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          >
            <option value={10}>10 baris</option>
            <option value={20}>20 baris</option>
            <option value={50}>50 baris</option>
            <option value={100}>100 baris</option>
          </select>
        </div>
      </div>

      <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
        <button
          type="button"
          disabled={saving}
          onClick={handleSaveGeneral}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan Umum'}</span>
        </button>
      </div>
    </div>
  );
}
