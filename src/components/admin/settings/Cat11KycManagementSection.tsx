import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  CheckCircle2,
  Lock,
  RefreshCw,
  Save,
  ScanFace,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { ProtectedKycImage } from '../../ProtectedKycImage';
import { Cat11Props } from './settingsTypes';

interface Props extends Cat11Props {
  activeSubTab: string;
}

export function Cat11KycManagementSection({
  activeSubTab,
  formSettings,
  setFormSettings,
  persistSettings,
  getAdminAuthHeaders,
  onRefresh,
  onNotify,
  onRunServerAction,
  isSuperAdmin,
  adminToken,
  identityVerifications,
}: Props) {
  const [saving, setSaving] = useState(false);
  const [overview, setOverview] = useState<{
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    approvalRatePct: number;
    geminiConfigured: boolean;
    provider: string;
    retentionDays: number;
    encryptionAlgorithm: string;
  } | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [purging, setPurging] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [kycBusyId, setKycBusyId] = useState<string | null>(null);
  const [kycFilter, setKycFilter] = useState<'pending' | 'all' | 'approved' | 'rejected'>('pending');

  const loadOverview = async () => {
    setLoadingOverview(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/kyc/overview', { headers });
      if (resp.ok) setOverview(await resp.json());
    } catch {
      // ignore
    } finally {
      setLoadingOverview(false);
    }
  };

  useEffect(() => {
    if (activeSubTab === 'kyc_overview' || activeSubTab === 'kyc_retention') {
      void loadOverview();
    }
  }, [activeSubTab]);

  const handleSaveKycPolicy = async (msg = 'Pengaturan Verifikasi Identitas & KYC berhasil disimpan.') => {
    setSaving(true);
    try {
      const providerNow = formSettings.kycProvider || 'gemini_vision';
      const providerCapable = providerNow === 'gemini_vision' && Boolean(overview?.geminiConfigured ?? true);
      const nextPayload = providerCapable
        ? formSettings
        : { ...formSettings, autoKycApprovalEnabled: false };
      if (!providerCapable && formSettings.autoKycApprovalEnabled) {
        setFormSettings((prev) => ({ ...prev, autoKycApprovalEnabled: false }));
      }
      const saved = await persistSettings(
        nextPayload,
        'KYC_SETTINGS_UPDATED',
        `provider=${providerNow} auto=${Boolean(nextPayload.autoKycApprovalEnabled ?? false)} retention=${nextPayload.kycRetentionDays || 90}d`
      );
      if (saved) {
        await onRefresh();
        onNotify('success', msg);
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan pengaturan KYC.');
    } finally {
      setSaving(false);
    }
  };

  const handlePurgeExpired = async () => {
    setPurging(true);
    setConfirmPurge(false);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/kyc/retention-purge', {
        method: 'POST',
        headers,
        body: JSON.stringify({ retentionDays: formSettings.kycRetentionDays ?? 90 }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(data?.error || 'Gagal menjalankan purge dokumen KYC.');
      await loadOverview();
      await onRefresh();
      onNotify(
        'success',
        `Purge selesai: ${data?.purgedRecords || 0} catatan & ${data?.filesRemoved || 0} file dokumen kedaluwarsa dihapus permanen.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menjalankan penghapusan dokumen KYC.');
    } finally {
      setPurging(false);
    }
  };

  const handleReviewItem = async (v: any, decision: 'approved' | 'rejected') => {
    if (!onRunServerAction) return;
    setKycBusyId(v.id);
    try {
      const ok = await onRunServerAction(decision === 'approved' ? 'kyc_approve' : 'kyc_reject', {
        id: v.id,
        userId: v.userId,
        note:
          decision === 'approved'
            ? 'Identitas & wajah disetujui oleh Admin (Settings Center).'
            : 'Ditolak oleh Admin. Pastikan foto e-KTP jelas & wajah sesuai.',
        verification: v,
      });
      if (ok) {
        await onRefresh();
        onNotify(
          decision === 'approved' ? 'success' : 'info',
          `Pengajuan KYC @${v.username} ${decision === 'approved' ? 'disetujui' : 'ditolak'}.`
        );
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui status KYC.');
    } finally {
      setKycBusyId(null);
    }
  };

  if (activeSubTab === 'kyc_overview') {
    const providerVal = formSettings.kycProvider || 'gemini_vision';
    const providerConfigured =
      providerVal === 'gemini_vision' ? Boolean(overview?.geminiConfigured) : providerVal === 'manual_only';
    const autoKycCapable = providerVal === 'gemini_vision' && Boolean(overview?.geminiConfigured);

    return (
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <BadgeCheck className="w-4 h-4 text-blue-600" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Ringkasan Metrik KYC (Neon PostgreSQL)</h3>
            </div>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Total Pengajuan</p>
              <p className="text-lg font-bold font-mono mt-1">{overview?.total ?? identityVerifications.length}</p>
            </div>
            <div className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-900">
              <p className="text-amber-700 dark:text-amber-400">Menunggu Review</p>
              <p className="text-lg font-bold font-mono mt-1">{overview?.pending ?? 0}</p>
            </div>
            <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900">
              <p className="text-emerald-700 dark:text-emerald-400">Disetujui</p>
              <p className="text-lg font-bold font-mono mt-1">{overview?.approved ?? 0}</p>
            </div>
            <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900">
              <p className="text-red-700 dark:text-red-400">Ditolak</p>
              <p className="text-lg font-bold font-mono mt-1">{overview?.rejected ?? 0}</p>
            </div>
            <div className="p-3.5 rounded-lg border border-blue-200 dark:border-blue-900">
              <p className="text-blue-700 dark:text-blue-400">Approval Rate</p>
              <p className="text-lg font-bold font-mono mt-1">{overview?.approvalRatePct ?? 0}%</p>
            </div>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-white">Provider Otomasi Verifikasi Identitas</span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border ${
                  providerConfigured
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {providerConfigured ? 'Configured' : 'Not Configured'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={providerVal}
                onChange={(e) => {
                  const nextProvider = e.target.value as any;
                  setFormSettings({
                    ...formSettings,
                    kycProvider: nextProvider,
                    ...(nextProvider !== 'gemini_vision' ? { autoKycApprovalEnabled: false } : {}),
                  });
                }}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs"
              >
                <option value="gemini_vision">Gemini Vision Server OCR + Face Match ({overview?.geminiConfigured ? 'Siap' : 'API Key Belum Diset'})</option>
                <option value="manual_only">Manual Admin Review Saja</option>
                <option value="veriff_external">Veriff External KYC (Not Configured)</option>
                <option value="sumsub_external">Sumsub External KYC (Not Configured)</option>
              </select>
              <label
                className={`flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs ${
                  autoKycCapable ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!autoKycCapable}
                  checked={Boolean(autoKycCapable && formSettings.autoKycApprovalEnabled !== false)}
                  onChange={(e) => setFormSettings({ ...formSettings, autoKycApprovalEnabled: e.target.checked })}
                />
                <span>Aktifkan Persetujuan Otomatis KYC oleh Sistem</span>
              </label>
            </div>
            {!autoKycCapable && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                {providerVal === 'manual_only'
                  ? 'Mode Manual Review aktif: seluruh pengajuan KYC diteruskan ke antrean review Admin tanpa persetujuan otomatis.'
                  : 'Provider KYC otomatis belum terintegrasi atau API key server belum aktif: persetujuan otomatis dinonaktifkan dan seluruh pengajuan aman diarahkan ke antrean review Admin.'}
              </p>
            )}
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveKycPolicy('Konfigurasi Provider KYC berhasil disimpan.')}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan Provider KYC'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (activeSubTab === 'kyc_thresholds') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
          <ScanFace className="w-4 h-4 text-blue-700 dark:text-blue-400 mt-0.5" />
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Ambang OCR e-KTP, Face Match &amp; Aturan Liveness
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Menentukan skor minimum kecocokan wajah, validasi keaslian dokumen, dan izin kirim ulang pengajuan.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Skor Minimum Face Match (%)</label>
            <input
              type="number"
              min={30}
              max={99}
              value={formSettings.kycMinFaceMatchScore ?? 65}
              onChange={(e) => setFormSettings({ ...formSettings, kycMinFaceMatchScore: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Skor Minimum Keyakinan OCR (%)</label>
            <input
              type="number"
              min={30}
              max={99}
              value={formSettings.kycMinOcrConfidence ?? 75}
              onChange={(e) => setFormSettings({ ...formSettings, kycMinOcrConfidence: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={formSettings.kycRequireFaceDetection !== false}
              onChange={(e) => setFormSettings({ ...formSettings, kycRequireFaceDetection: e.target.checked })}
            />
            <span>Wajib Deteksi Wajah pada e-KTP &amp; Selfie Kamera 2</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={formSettings.kycRequireConsistencyCheck !== false}
              onChange={(e) => setFormSettings({ ...formSettings, kycRequireConsistencyCheck: e.target.checked })}
            />
            <span>Wajib Cek Konsistensi NIK, Nama &amp; Tanggal Lahir</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={formSettings.kycRequireTamperingCheck !== false}
              onChange={(e) => setFormSettings({ ...formSettings, kycRequireTamperingCheck: e.target.checked })}
            />
            <span>Aktifkan Deteksi Rekaman Layar / Tampering Dokumen</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(formSettings.kycRequireLivenessCheck)}
              onChange={(e) => setFormSettings({ ...formSettings, kycRequireLivenessCheck: e.target.checked })}
            />
            <span>Wajib Verifikasi Liveness Selfie Kamera Langsung</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer sm:col-span-2">
            <input
              type="checkbox"
              checked={formSettings.kycAllowManualResubmit !== false}
              onChange={(e) => setFormSettings({ ...formSettings, kycAllowManualResubmit: e.target.checked })}
            />
            <span>Izinkan Publisher mengirim ulang verifikasi jika ditolak Admin</span>
          </label>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveKycPolicy('Ambang batas OCR & Face Match KYC disimpan.')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Ambang Verifikasi KYC'}</span>
          </button>
        </div>
      </div>
    );
  }

  if (activeSubTab === 'kyc_retention') {
    return (
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex items-start gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
            <ShieldCheck className="w-4 h-4 text-emerald-600 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Enkripsi Brankas KYC &amp; Kebijakan Retensi Dokumen
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Dokumen e-KTP dan selfie disimpan terenkripsi dengan AES-256-GCM pada brankas privat server (hanya dapat dilihat oleh Admin terautentikasi).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 text-xs">
              <p className="text-slate-500">Algoritma Enkripsi Brankas</p>
              <p className="font-mono font-bold text-emerald-700 dark:text-emerald-300 mt-1">
                {overview?.encryptionAlgorithm || 'AES-256-GCM'} (Server Vault Protected)
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Batas Retensi Dokumen Selesai (Hari)</label>
              <input
                type="number"
                min={7}
                max={3650}
                value={formSettings.kycRetentionDays ?? 90}
                onChange={(e) => setFormSettings({ ...formSettings, kycRetentionDays: Math.max(7, Number(e.target.value) || 90) })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            {isSuperAdmin ? (
              <button
                type="button"
                disabled={purging}
                onClick={() => setConfirmPurge(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{purging ? 'Membersihkan...' : `Purge Dokumen > ${formSettings.kycRetentionDays ?? 90} Hari`}</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300 font-semibold">
                <Lock className="w-3.5 h-3.5" /> Purge dokumen kedaluwarsa khusus Super Admin
              </span>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveKycPolicy('Kebijakan retensi KYC disimpan.')}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Simpan Retensi</span>
            </button>
          </div>
        </div>

        {confirmPurge && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">Konfirmasi Hapus Dokumen KYC Kedaluwarsa</h4>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                File gambar e-KTP dan wajah yang sudah selesai direview lebih dari {formSettings.kycRetentionDays ?? 90} hari akan dihapus permanen dari brankas server.
              </p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setConfirmPurge(false)} className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer">
                  Batal
                </button>
                <button type="button" onClick={() => void handlePurgeExpired()} className="px-4 py-2 bg-red-700 text-white rounded-lg text-xs font-semibold cursor-pointer">
                  Ya, Purge Permanen
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // activeSubTab === 'kyc_queue'
  const filtered = identityVerifications.filter((v) => kycFilter === 'all' || v.status === kycFilter);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(['pending', 'all', 'approved', 'rejected'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setKycFilter(f)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
              kycFilter === f
                ? 'bg-slate-900 dark:bg-blue-700 border-slate-900 text-white'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
            }`}
          >
            {f === 'pending' ? 'Menunggu Review' : f === 'all' ? 'Semua' : f === 'approved' ? 'Disetujui' : 'Ditolak'}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
          Tidak ada pengajuan verifikasi identitas pada filter ini.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.slice(0, 20).map((v) => (
            <div key={v.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                <div>
                  <span className="text-xs font-bold text-slate-900 dark:text-white">{v.fullName || v.username}</span>
                  <span className="ml-2 font-mono text-[11px] text-slate-500">@{v.username} · NIK: {v.nik || '-'}</span>
                </div>
                <span className="font-mono text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                  {v.status} · Skor {v.systemScore ?? 0}%
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ProtectedKycImage
                  src={v.ktpImageUrl}
                  fallbackData={v.ktpImageData}
                  adminToken={adminToken}
                  alt={`KTP ${v.fullName}`}
                  missingLabel="Foto e-KTP tidak tersedia"
                  className="w-full h-36 object-contain bg-slate-900 rounded-md"
                />
                <ProtectedKycImage
                  src={v.selfieImageUrl}
                  fallbackData={v.selfieImageData}
                  adminToken={adminToken}
                  alt={`Selfie ${v.fullName}`}
                  missingLabel="Foto wajah tidak tersedia"
                  className="w-full h-36 object-contain bg-slate-900 rounded-md"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={kycBusyId === v.id}
                  onClick={() => void handleReviewItem(v, 'approved')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Setujui</span>
                </button>
                <button
                  type="button"
                  disabled={kycBusyId === v.id}
                  onClick={() => void handleReviewItem(v, 'rejected')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-red-300 text-red-700 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Tolak</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
