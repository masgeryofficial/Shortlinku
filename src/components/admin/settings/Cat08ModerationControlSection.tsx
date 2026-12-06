import React, { useState } from 'react';
import { History, Save, Scale, ShieldAlert } from 'lucide-react';
import { AccountAppealsTab } from '../AccountAppealsTab';
import { Cat08Props } from './settingsTypes';

interface Props extends Cat08Props {
  activeSubTab: string;
}

export function Cat08ModerationControlSection({
  activeSubTab,
  formSettings,
  setFormSettings,
  persistSettings,
  onRefresh,
  onNotify,
  renderAutoModerationCard,
  auditLogs,
}: Props) {
  const [saving, setSaving] = useState(false);

  const handleSaveModeration = async () => {
    setSaving(true);
    try {
      const saved = await persistSettings(
        formSettings,
        'USER_MODERATION_POLICY_UPDATED',
        `autoMod=${Boolean(formSettings.autoModerationEnabled)} appeals=${formSettings.autoModerationAllowAppeals !== false}`
      );
      if (saved) {
        await onRefresh();
        onNotify('success', 'Kebijakan moderasi akun, sanksi otomatis & banding berhasil disimpan.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan kebijakan moderasi.');
    } finally {
      setSaving(false);
    }
  };

  if (activeSubTab === 'appeals_queue') {
    return (
      <div className="space-y-4">
        <div className="bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/60 rounded-xl px-4 py-3 flex items-center gap-2 text-xs text-blue-900 dark:text-blue-200">
          <Scale className="w-4 h-4 shrink-0" />
          <span>Antrean Banding Akun langsung terhubung dengan database sanksi &amp; akun pengguna di Neon PostgreSQL.</span>
        </div>
        <AccountAppealsTab onRefreshUsers={onRefresh} onNotify={onNotify} />
      </div>
    );
  }

  if (activeSubTab === 'moderation_history') {
    const modLogs = auditLogs.filter((l) => {
      const act = `${l.action} ${l.targetType}`.toUpperCase();
      return (
        act.includes('SUSPEND') ||
        act.includes('BAN') ||
        act.includes('MODERATION') ||
        act.includes('APPEAL') ||
        act.includes('SANCTION') ||
        act.includes('FRAUD') ||
        act.includes('USER_')
      );
    });

    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <History className="w-4 h-4 text-slate-700 dark:text-slate-300" />
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Riwayat Aksi Moderasi &amp; Sanksi Akun ({modLogs.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Catatan audit aktivitas suspend, ban, pemulihan akun, dan keputusan banding Admin.
            </p>
          </div>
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
              {modLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center font-sans text-slate-500">
                    Belum ada catatan aksi moderasi akun.
                  </td>
                </tr>
              ) : (
                modLogs.slice(0, 60).map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 px-4 text-slate-500 whitespace-nowrap">{new Date(a.createdAt).toLocaleString('id-ID')}</td>
                    <td className="py-2 px-4">{a.actorId.slice(0, 12)}</td>
                    <td className="py-2 px-4 font-semibold">{a.action}</td>
                    <td className="py-2 px-4">{a.targetType}:{a.targetId.slice(0, 10)}</td>
                    <td className="py-2 px-4 font-sans text-slate-600 dark:text-slate-400">{a.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // activeSubTab === 'auto_sanctions'
  return (
    <div className="space-y-5">
      {renderAutoModerationCard(false)}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <ShieldAlert className="w-4 h-4 text-amber-600" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Kontrol Banding &amp; Konfirmasi Ban Permanen</h3>
        </div>
        <div className="space-y-3 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={formSettings.autoModerationAllowAppeals !== false}
              onChange={(e) => setFormSettings({ ...formSettings, autoModerationAllowAppeals: e.target.checked })}
            />
            <span>Izinkan pengguna yang terkena Suspend / Banned mengajukan permohonan Banding Akun</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={formSettings.permanentBanRequireExplicitConfirm !== false}
              onChange={(e) => setFormSettings({ ...formSettings, permanentBanRequireExplicitConfirm: e.target.checked })}
            />
            <span>Wajibkan konfirmasi eksplisit Admin sebelum menjatuhkan Banned Permanen</span>
          </label>
        </div>
        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveModeration}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan Moderasi'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
