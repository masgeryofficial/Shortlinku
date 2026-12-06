import React, { useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Pencil,
  Plus,
  Save,
  Trash2,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { DEFAULT_BANK_TRANSFER_ACCOUNTS, formatIdr, formatUsdClean } from '../../../lib/defaults';
import { Cat05Props } from './settingsTypes';

interface Props extends Cat05Props {
  activeSubTab: string;
}

export function Cat05BankTopupSection({
  activeSubTab,
  formSettings,
  setFormSettings,
  persistSettings,
  onRefresh,
  onNotify,
  onRunServerAction,
  currentBankAccounts,
  newBankName,
  setNewBankName,
  newBankAccountNumber,
  setNewBankAccountNumber,
  newBankAccountHolder,
  setNewBankAccountHolder,
  editingBankId,
  setEditingBankId,
  editBankName,
  setEditBankName,
  editBankAccountNumber,
  setEditBankAccountNumber,
  editBankAccountHolder,
  setEditBankAccountHolder,
  savingBankAccounts,
  onSaveBankAccountsOnly,
  onAddBankAccount,
  topups,
}: Props) {
  const [newBankInstructions, setNewBankInstructions] = useState('');
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [busyTopupId, setBusyTopupId] = useState<string | null>(null);

  const handleSaveTopupPolicy = async () => {
    setSavingPolicy(true);
    try {
      const saved = await persistSettings(
        formSettings,
        'TOPUP_POLICY_UPDATED',
        `minIdr=${formSettings.minTopupIdr || 50000} maxIdr=${formSettings.maxTopupIdr || 50000000}`
      );
      if (saved) {
        await onRefresh();
        onNotify('success', 'Aturan limit, biaya admin & instruksi top-up Advertiser berhasil disimpan.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan kebijakan top-up.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleReviewTopup = async (topupId: string, nextStatus: 'paid' | 'rejected') => {
    if (!onRunServerAction) return;
    setBusyTopupId(topupId);
    try {
      const ok = await onRunServerAction('topup_status', {
        id: topupId,
        status: nextStatus,
        adminNote: nextStatus === 'paid' ? 'Diverifikasi via Settings Center' : 'Ditolak oleh Admin',
      });
      if (ok) {
        await onRefresh();
        onNotify(
          nextStatus === 'paid' ? 'success' : 'info',
          nextStatus === 'paid'
            ? 'Top-up disetujui dan saldo Advertiser otomatis bertambah.'
            : 'Permintaan top-up ditolak.'
        );
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui status top-up.');
    } finally {
      setBusyTopupId(null);
    }
  };

  if (activeSubTab === 'topup_policy') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Wallet className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Limit Top-Up, Biaya Admin, Tenggat &amp; Refund Advertiser
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Mengatur nominal minimal/maksimal invoice top-up Advertiser, batas waktu pembayaran, serta instruksi transfer global.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Min. Top-Up (IDR)</label>
            <input
              type="number"
              min={10000}
              step={5000}
              value={formSettings.minTopupIdr ?? 50000}
              onChange={(e) => setFormSettings({ ...formSettings, minTopupIdr: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Max. Top-Up (IDR)</label>
            <input
              type="number"
              min={100000}
              step={100000}
              value={formSettings.maxTopupIdr ?? 50000000}
              onChange={(e) => setFormSettings({ ...formSettings, maxTopupIdr: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Min. Deposit (USD)</label>
            <input
              type="number"
              min={1}
              value={formSettings.minDepositUsd ?? 10}
              onChange={(e) => setFormSettings({ ...formSettings, minDepositUsd: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Biaya Admin Top-Up (%)</label>
            <input
              type="number"
              min={0}
              max={25}
              step={0.1}
              value={formSettings.topupAdminFeePct ?? 0}
              onChange={(e) => setFormSettings({ ...formSettings, topupAdminFeePct: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tenggat Pembayaran Invoice (Jam)</label>
            <input
              type="number"
              min={1}
              max={168}
              value={formSettings.topupPaymentDeadlineHours ?? 24}
              onChange={(e) => setFormSettings({ ...formSettings, topupPaymentDeadlineHours: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-4">
            <input
              type="checkbox"
              checked={formSettings.advertiserBalanceWithdrawEnabled !== false}
              onChange={(e) => setFormSettings({ ...formSettings, advertiserBalanceWithdrawEnabled: e.target.checked })}
            />
            <span>Izinkan Pengajuan Refund / Tarik Sisa Saldo Advertiser</span>
          </label>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Instruksi Transfer Global (Tampil di Halaman Top-Up Advertiser)
          </label>
          <textarea
            rows={3}
            value={formSettings.topupTransferInstructions ?? ''}
            onChange={(e) => setFormSettings({ ...formSettings, topupTransferInstructions: e.target.value })}
            placeholder="Transfer tepat hingga digit terakhir dan unggah bukti transfer agar Admin dapat menyetujui saldo Anda."
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
          />
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={savingPolicy}
            onClick={handleSaveTopupPolicy}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingPolicy ? 'Menyimpan...' : 'Simpan Kebijakan Top-Up'}</span>
          </button>
        </div>
      </div>
    );
  }

  if (activeSubTab === 'topup_queue') {
    const sorted = [...topups].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const pendingCount = sorted.filter((t) => t.status === 'pending' || t.status === 'awaiting_verification').length;

    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Antrean Verifikasi Top-Up Manual Advertiser ({pendingCount} Menunggu)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Setujui atau tolak bukti transfer manual yang masuk dari dashboard Advertiser.
            </p>
          </div>
        </div>
        <div className="max-h-96 overflow-x-auto overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                <th className="py-2.5 px-4">Waktu / ID</th>
                <th className="py-2.5 px-4">Nominal</th>
                <th className="py-2.5 px-4">Metode</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sorted.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Belum ada transaksi top-up Advertiser tercatat.
                  </td>
                </tr>
              ) : (
                sorted.slice(0, 60).map((tp) => (
                  <tr key={tp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-mono text-[11px]">
                      <div className="font-bold text-slate-900 dark:text-white">{tp.id}</div>
                      <div className="text-slate-500">{new Date(tp.createdAt).toLocaleString('id-ID')}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono">
                      <div className="font-bold">{formatUsdClean(tp.amountUsd || 0)}</div>
                      {tp.amountIdr ? <div className="text-[11px] text-slate-500">{formatIdr(tp.amountIdr)}</div> : null}
                    </td>
                    <td className="py-2.5 px-4 uppercase font-mono text-[11px]">
                      {tp.method}
                      {(tp.channel || tp.referenceCode || tp.adminNote) && (
                        <div className="normal-case font-sans text-slate-500">
                          {tp.channel || tp.referenceCode || tp.adminNote}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          tp.status === 'paid'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : tp.status === 'pending' || tp.status === 'awaiting_verification'
                            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                            : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                        }`}
                      >
                        {tp.status === 'awaiting_verification' ? 'Menunggu Verifikasi' : tp.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {(tp.status === 'pending' || tp.status === 'awaiting_verification') && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyTopupId === tp.id}
                            onClick={() => void handleReviewTopup(tp.id, 'paid')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Setujui</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyTopupId === tp.id}
                            onClick={() => void handleReviewTopup(tp.id, 'rejected')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 border border-red-300 text-red-700 rounded text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>Tolak</span>
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // activeSubTab === 'bank_accounts'
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Building2 className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Daftar Rekening Transfer Bank (Top-Up Advertiser)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Rekening aktif otomatis muncul pada modal/halaman Top-Up saldo Advertiser.
            </p>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={formSettings.bankTransferEnabled !== false}
            onChange={(e) => setFormSettings({ ...formSettings, bankTransferEnabled: e.target.checked })}
          />
          <span>Aktifkan Transfer Bank</span>
        </label>
      </div>

      {/* Add form */}
      <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Tambah Rekening Bank Penerima</p>
          <div className="flex flex-wrap gap-1.5">
            {['Bank BCA', 'Bank BRI', 'Bank BNI', 'Bank Mandiri', 'SeaBank', 'Bank Jago'].map((presetBank) => (
              <button
                key={presetBank}
                type="button"
                onClick={() => setNewBankName(presetBank)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer ${
                  newBankName === presetBank
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {presetBank}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={newBankName}
            onChange={(e) => setNewBankName(e.target.value)}
            placeholder="Nama Bank (mis. Bank BCA)"
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
          />
          <input
            type="text"
            value={newBankAccountNumber}
            onChange={(e) => setNewBankAccountNumber(e.target.value)}
            placeholder="Nomor Rekening"
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
          />
          <input
            type="text"
            value={newBankAccountHolder}
            onChange={(e) => setNewBankAccountHolder(e.target.value)}
            placeholder="Atas Nama Penerima"
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
          />
        </div>
        <input
          type="text"
          value={newBankInstructions}
          onChange={(e) => setNewBankInstructions(e.target.value)}
          placeholder="Catatan / instruksi khusus rekening ini (opsional)"
          className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
        />

        <div className="flex justify-end">
          <button
            type="button"
            disabled={savingBankAccounts}
            onClick={async () => {
              if (!newBankInstructions.trim()) {
                await onAddBankAccount();
              } else {
                const bankName = newBankName.trim();
                const accountNumber = newBankAccountNumber.trim();
                const accountHolder = newBankAccountHolder.trim();
                if (!bankName || !accountNumber || !accountHolder) {
                  onNotify('error', 'Harap lengkapi Nama Bank, Nomor Rekening, dan Nama Penerima.');
                  return;
                }
                const nextAccounts = [
                  ...currentBankAccounts,
                  {
                    id: `bank_${Date.now().toString(36)}`,
                    bankName,
                    accountNumber,
                    accountHolder,
                    instructions: newBankInstructions.trim(),
                    enabled: true,
                    updatedAt: new Date().toISOString(),
                  },
                ];
                const ok = await onSaveBankAccountsOnly(
                  nextAccounts,
                  formSettings.bankTransferEnabled ?? true,
                  `Rekening ${bankName} ditambahkan.`
                );
                if (ok) {
                  setNewBankName('');
                  setNewBankAccountNumber('');
                  setNewBankAccountHolder('');
                  setNewBankInstructions('');
                }
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{savingBankAccounts ? 'Menyimpan...' : 'Tambah & Simpan Rekening'}</span>
          </button>
        </div>
      </div>

      {/* Bank accounts list */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
            Rekening Terdaftar ({currentBankAccounts.length})
          </p>
          {currentBankAccounts.length === 0 && (
            <button
              type="button"
              onClick={() => onSaveBankAccountsOnly(DEFAULT_BANK_TRANSFER_ACCOUNTS)}
              className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Muat Rekening Default
            </button>
          )}
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          {currentBankAccounts.map((acc) => {
            const isEditing = editingBankId === acc.id;
            return (
              <div key={acc.id} className="p-3.5 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                {isEditing ? (
                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={editBankName}
                      onChange={(e) => setEditBankName(e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded text-xs"
                    />
                    <input
                      type="text"
                      value={editBankAccountNumber}
                      onChange={(e) => setEditBankAccountNumber(e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded text-xs font-mono"
                    />
                    <input
                      type="text"
                      value={editBankAccountHolder}
                      onChange={(e) => setEditBankAccountHolder(e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded text-xs"
                    />
                  </div>
                ) : (
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">{acc.bankName}</span>
                      <span className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400">{acc.accountNumber}</span>
                      <span className={`text-[10px] font-bold uppercase ${acc.enabled !== false ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}`}>
                        · {acc.enabled !== false ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Penerima: <span className="font-medium">{acc.accountHolder}</span>
                      {acc.instructions ? ` · ${acc.instructions}` : ''}
                    </p>
                  </div>
                )}

                <div className="flex items-center gap-2 shrink-0">
                  {isEditing ? (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = currentBankAccounts.map((item) =>
                            item.id === acc.id
                              ? { ...item, bankName: editBankName.trim(), accountNumber: editBankAccountNumber.trim(), accountHolder: editBankAccountHolder.trim() }
                              : item
                          );
                          const ok = await onSaveBankAccountsOnly(next, formSettings.bankTransferEnabled ?? true, 'Rekening diperbarui.');
                          if (ok) setEditingBankId(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 text-white rounded text-[11px] font-semibold cursor-pointer"
                      >
                        <Check className="w-3 h-3" /> Simpan
                      </button>
                      <button type="button" onClick={() => setEditingBankId(null)} className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded text-[11px] cursor-pointer">
                        <X className="w-3 h-3" /> Batal
                      </button>
                    </>
                  ) : (
                    <>
                      <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={acc.enabled !== false}
                          onChange={(e) => {
                            const next = currentBankAccounts.map((item) => (item.id === acc.id ? { ...item, enabled: e.target.checked } : item));
                            setFormSettings({ ...formSettings, advertiserBankAccounts: next });
                          }}
                        />
                        <span>Aktif</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBankId(acc.id);
                          setEditBankName(acc.bankName);
                          setEditBankAccountNumber(acc.accountNumber);
                          setEditBankAccountHolder(acc.accountHolder);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 dark:border-slate-700 rounded text-[11px] font-semibold cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = currentBankAccounts.filter((item) => item.id !== acc.id);
                          await onSaveBankAccountsOnly(next, formSettings.bankTransferEnabled ?? true, `Rekening ${acc.bankName} dihapus.`);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 rounded text-[11px] font-semibold cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> Hapus
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
        <button
          type="button"
          disabled={savingBankAccounts}
          onClick={() => void onSaveBankAccountsOnly(currentBankAccounts, formSettings.bankTransferEnabled !== false)}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{savingBankAccounts ? 'Menyimpan...' : 'Simpan Pengaturan Transfer Bank'}</span>
        </button>
      </div>
    </div>
  );
}
