import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Database,
  Download,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

type AuditStatus = 'PASS' | 'FAIL' | 'NOT VERIFIED';

interface AuditCheckRow {
  id: string;
  category: string;
  item: string;
  status: AuditStatus;
  evidence: string;
  causeAndFix?: string;
}

interface TableAuditRow {
  tableName: string;
  exists: boolean;
  rowCount: number;
  columnCount: number;
  indexCount: number;
  foreignKeyCount: number;
}

interface NeonDeepAuditPayload {
  ok: boolean;
  auditedAt: string;
  readOnly: boolean;
  auditQueryError?: string | null;
  summary: {
    pass: number;
    fail: number;
    notVerified: number;
    total: number;
  };
  environment: {
    runtimeEnv: string;
    envVarUsed: string;
    isolatedFromProduction: boolean;
    backgroundJobsEnabled: boolean;
    blockedReason: string | null;
    pgVersion: string;
    urlConfig: {
      productionStatus: 'CONFIGURED' | 'PARTIAL' | 'NOT CONFIGURED';
      productionConfigured: boolean;
      publicAppUrl: string | null;
      siteUrl: string | null;
      emailAssetBaseUrl: string | null;
      sdkBaseUrl: string | null;
      variables?: Record<
        'PUBLIC_APP_URL' | 'SITE_URL' | 'EMAIL_ASSET_BASE_URL' | 'SDK_BASE_URL',
        {
          envName: string;
          status: 'CONFIGURED' | 'NOT CONFIGURED';
          value: string | null;
          hostType: string;
          reason: string | null;
        }
      >;
      configuredVars: Record<string, boolean>;
      firebaseStorage?: {
        configured: boolean;
        bucket: string;
        publicEmailAssetsPrefix: string;
      };
      isPreviewOrigin: boolean;
      sdkUsesPublicDomain: boolean;
      emailAssetsUsePublicDomain: boolean;
    };
  };
  tablesSummary: {
    expectedCount: number;
    existingCount: number;
    missingTables: string[];
    totalIndexes: number;
    totalForeignKeys: number;
    tables: TableAuditRow[];
  };
  consistency: {
    users: {
      totalUsers: number;
      negativeBalances: number;
      duplicateEmails: number;
      sumPublisherAvailableUsd: number;
      sumPublisherPendingUsd: number;
      sumAdvertiserBalanceUsd: number;
      sumPromoCreditUsd: number;
    };
    walletLedger: {
      totalEntries: number;
      duplicateIds: number;
      duplicateReferences: number;
      negativeEntriesCount: number;
    };
    payouts: {
      totalWithdrawals: number;
      negativeWithdrawals: number;
      orphanWithdrawals: number;
      totalTopups: number;
      negativeTopups: number;
      orphanTopups: number;
    };
    campaigns: {
      totalCampaigns: number;
      activeCampaigns: number;
      fundedActiveCampaigns: number;
      overspentCampaigns: number;
      negativeBudgetCampaigns: number;
      previewOrLocalCreativeUrls: number;
    };
    websites: {
      totalWebsites: number;
      approvedWebsites: number;
      pendingWebsites: number;
      blockedOrRejectedWebsites: number;
    };
    adUnits: {
      totalUnits: number;
      activeApprovedUnits: number;
      approvedSiteActiveUnits: number;
      orphanUnits: number;
    };
  };
  emailAudit: {
    totalDbTemplates: number;
    missingTemplateKeys: string[];
    templatesWithPreviewOrLocalUrl: number;
    brandingLogoUrl: string;
    brandingBannerUrl: string;
    smtp: Record<string, any>;
    probes: {
      logo: Record<string, any> | null;
      banner: Record<string, any> | null;
      localEmailAsset: Record<string, any>;
    };
  };
  adServerAudit: {
    sdkBaseUrl: string;
    localSdkCheck: Record<string, any>;
    externalSdkProbe: Record<string, any>;
  };
  checks: AuditCheckRow[];
}

interface AdminNeonAuditSectionProps {
  getAdminAuthHeaders: () => Promise<Record<string, string>>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const AdminNeonAuditSection: React.FC<AdminNeonAuditSectionProps> = ({
  getAdminAuthHeaders,
  onNotify,
}) => {
  const [audit, setAudit] = useState<NeonDeepAuditPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tableSearch, setTableSearch] = useState('');
  const [showOnlyNonEmpty, setShowOnlyNonEmpty] = useState(false);

  const runReadOnlyAudit = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/neon-deep-audit', {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || `Audit gagal dijalankan (HTTP ${resp.status}).`);
      }
      setAudit(data as NeonDeepAuditPayload);
      onNotify(
        'success',
        `Audit Read-Only selesai: ${data.summary?.pass || 0} PASS, ${data.summary?.fail || 0} FAIL, ${data.summary?.notVerified || 0} NOT VERIFIED.`
      );
    } catch (err: any) {
      const msg = err?.message || 'Gagal menjalankan audit database Neon PostgreSQL.';
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setLoading(false);
    }
  };

  const filteredTables = useMemo(() => {
    if (!audit?.tablesSummary?.tables) return [];
    const q = tableSearch.trim().toLowerCase();
    return audit.tablesSummary.tables.filter((t) => {
      if (showOnlyNonEmpty && t.rowCount === 0) return false;
      if (q && !t.tableName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [audit, tableSearch, showOnlyNonEmpty]);

  const buildMarkdownReport = (data: NeonDeepAuditPayload): string => {
    const lines = [
      `# Laporan Audit Read-Only SHORTLINKU (${new Date(data.auditedAt).toLocaleString('id-ID')})`,
      '',
      `- **Runtime**: \`${data.environment.runtimeEnv}\` · **Database Env**: \`${data.environment.envVarUsed}\` · **Isolated**: ${data.environment.isolatedFromProduction ? 'Ya' : 'Tidak'} · **Background Jobs**: ${data.environment.backgroundJobsEnabled ? 'Aktif' : 'Nonaktif'}`,
      `- **Tabel**: ${data.tablesSummary.existingCount}/${data.tablesSummary.expectedCount} · **Total Indeks**: ${data.tablesSummary.totalIndexes} · **Total Foreign Keys**: ${data.tablesSummary.totalForeignKeys}`,
      `- **Ringkasan**: ${data.summary.pass} PASS | ${data.summary.fail} FAIL | ${data.summary.notVerified} NOT VERIFIED`,
      '',
      '| Kategori | Item Pengujian | Status | Bukti | Penyebab & Solusi |',
      '|---|---|---|---|---|',
      ...data.checks.map(
        (c) =>
          `| ${c.category} | ${c.item} | **${c.status}** | ${c.evidence.replace(/\|/g, '/')} | ${(c.causeAndFix || '—').replace(/\|/g, '/')} |`
      ),
    ];
    return lines.join('\n');
  };

  const handleCopyMarkdown = async () => {
    if (!audit) return;
    try {
      await navigator.clipboard.writeText(buildMarkdownReport(audit));
      onNotify('success', 'Laporan PASS / FAIL / NOT VERIFIED disalin dalam format Markdown.');
    } catch {
      onNotify('error', 'Gagal menyalin laporan ke clipboard.');
    }
  };

  const handleDownloadJson = () => {
    if (!audit) return;
    const blob = new Blob([JSON.stringify(audit, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shortlinku-neon-audit-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderStatusLabel = (status: AuditStatus) => {
    if (status === 'PASS') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>PASS</span>
        </span>
      );
    }
    if (status === 'FAIL') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-400 whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span>FAIL</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>NOT VERIFIED</span>
      </span>
    );
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Audit Database Neon &amp; Kesiapan Rilis (Read-Only Super Admin)
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Memeriksa 50 tabel Neon PostgreSQL, indeks, foreign key, konsistensi saldo &amp; wallet ledger, 65 template email, dan akses anonim SDK/aset tanpa memodifikasi data atau menyentuh Production.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {audit && (
            <>
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Salin Laporan</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh JSON</span>
              </button>
            </>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void runReadOnlyAudit()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Mengaudit Neon PG...' : audit ? 'Jalankan Ulang Audit' : 'Jalankan Audit Read-Only'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {!audit && !loading && (
        <div className="py-8 px-4 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl space-y-2">
          <ShieldCheck className="w-6 h-6 text-slate-400 mx-auto" />
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Audit Read-Only Siap Dijalankan oleh Super Admin
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
            Klik tombol di kanan atas untuk menginspeksi seluruh 50 tabel Neon PostgreSQL aktif, integritas keuangan, dan hasil probe HTTP anonim tanpa cookie.
          </p>
        </div>
      )}

      {loading && !audit && (
        <div className="space-y-2">
          <div className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
          <div className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
          <div className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
        </div>
      )}

      {audit && (
        <div className="space-y-6">
          {audit.auditQueryError && (
            <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 font-mono">
              Query Audit Error: {audit.auditQueryError}
            </div>
          )}
          {/* Summary Metrics Strip */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Pemeriksaan PASS</p>
              <p className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                {audit.summary.pass} / {audit.summary.total}
              </p>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Pemeriksaan FAIL</p>
              <p className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${audit.summary.fail > 0 ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-white'}`}>
                {audit.summary.fail}
              </p>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">NOT VERIFIED</p>
              <p className="text-lg font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-0.5">
                {audit.summary.notVerified}
              </p>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Tabel / Indeks / FK</p>
              <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {audit.tablesSummary.existingCount}/{audit.tablesSummary.expectedCount} · {audit.tablesSummary.totalIndexes} · {audit.tablesSummary.totalForeignKeys}
              </p>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Isolasi DB &amp; Jobs</p>
              <p className="text-xs font-bold font-mono text-slate-900 dark:text-white mt-1.5 truncate">
                {audit.environment.envVarUsed} · Jobs:{audit.environment.backgroundJobsEnabled ? 'ON' : 'OFF'}
              </p>
            </div>
          </div>

          {/* Environment & Production URL Config Snapshot */}
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-900 dark:text-white">
                  Status 4 Konfigurasi Production URL (Tanpa Fallback Preview)
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                    audit.environment.urlConfig.productionStatus === 'CONFIGURED'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                      : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                  }`}
                >
                  {audit.environment.urlConfig.productionStatus}
                </span>
              </div>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Diaudit: {new Date(audit.auditedAt).toLocaleString('id-ID')} · Runtime: {audit.environment.runtimeEnv}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-[11px]">
              {(
                ['PUBLIC_APP_URL', 'SITE_URL', 'EMAIL_ASSET_BASE_URL', 'SDK_BASE_URL'] as const
              ).map((varKey) => {
                const info = audit.environment.urlConfig.variables?.[varKey];
                const isCfg = info?.status === 'CONFIGURED';
                return (
                  <div
                    key={varKey}
                    className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">{varKey}</span>
                      <span
                        className={`text-[10px] font-bold uppercase ${
                          isCfg
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {info?.status || 'NOT CONFIGURED'}
                      </span>
                    </div>
                    <div className="text-slate-700 dark:text-slate-300 break-all">
                      {info?.value || 'NOT CONFIGURED — menunggu URL Cloud Run / custom domain'}
                    </div>
                    {info?.reason && !isCfg && (
                      <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                        {info.reason}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {audit.environment.urlConfig.firebaseStorage && (
              <div className="text-[11px] text-slate-600 dark:text-slate-300 pt-1">
                Firebase Storage Publik:{' '}
                <span className="font-mono font-semibold">
                  {audit.environment.urlConfig.firebaseStorage.bucket || 'NOT CONFIGURED'}
                </span>{' '}
                (prefix: <span className="font-mono">{audit.environment.urlConfig.firebaseStorage.publicEmailAssetsPrefix}</span>)
              </div>
            )}
          </div>

          {/* Detailed Verification Checks Table */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Hasil Verifikasi Menyeluruh (PASS / FAIL / NOT VERIFIED)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 bg-slate-50/40 dark:bg-slate-800/30">
                    <th className="py-2.5 px-3.5 font-semibold">Kategori</th>
                    <th className="py-2.5 px-3.5 font-semibold">Item Pengujian</th>
                    <th className="py-2.5 px-3.5 font-semibold">Status</th>
                    <th className="py-2.5 px-3.5 font-semibold">Bukti Aktual</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {audit.checks.map((chk) => (
                    <tr key={chk.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 align-top">
                      <td className="py-2.5 px-3.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">{chk.category}</td>
                      <td className="py-2.5 px-3.5 font-medium text-slate-900 dark:text-white">
                        <div>{chk.item}</div>
                        {chk.causeAndFix && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{chk.causeAndFix}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5">{renderStatusLabel(chk.status)}</td>
                      <td className="py-2.5 px-3.5 font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all">
                        {chk.evidence}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Financial & Ad Entities Consistency Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="font-bold text-slate-900 dark:text-white">Saldo &amp; Akun Pengguna</div>
              <div className="space-y-1 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                <div className="flex justify-between"><span>Total Users</span><span>{audit.consistency.users.totalUsers}</span></div>
                <div className="flex justify-between"><span>Saldo Negatif</span><span>{audit.consistency.users.negativeBalances}</span></div>
                <div className="flex justify-between"><span>Duplikat Email</span><span>{audit.consistency.users.duplicateEmails}</span></div>
                <div className="flex justify-between"><span>Pub Available ($)</span><span>${audit.consistency.users.sumPublisherAvailableUsd.toFixed(4)}</span></div>
                <div className="flex justify-between"><span>Adv Balance ($)</span><span>${audit.consistency.users.sumAdvertiserBalanceUsd.toFixed(4)}</span></div>
              </div>
            </div>

            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="font-bold text-slate-900 dark:text-white">Wallet Ledger &amp; Transaksi</div>
              <div className="space-y-1 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                <div className="flex justify-between"><span>Entri Ledger</span><span>{audit.consistency.walletLedger.totalEntries}</span></div>
                <div className="flex justify-between"><span>Duplikat ID / Ref</span><span>{audit.consistency.walletLedger.duplicateIds} / {audit.consistency.walletLedger.duplicateReferences}</span></div>
                <div className="flex justify-between"><span>Withdrawals (Orphan)</span><span>{audit.consistency.payouts.totalWithdrawals} ({audit.consistency.payouts.orphanWithdrawals})</span></div>
                <div className="flex justify-between"><span>Topups (Orphan)</span><span>{audit.consistency.payouts.totalTopups} ({audit.consistency.payouts.orphanTopups})</span></div>
              </div>
            </div>

            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="font-bold text-slate-900 dark:text-white">Campaign, Website &amp; Ad Unit</div>
              <div className="space-y-1 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                <div className="flex justify-between"><span>Campaign Aktif (Funded)</span><span>{audit.consistency.campaigns.activeCampaigns} ({audit.consistency.campaigns.fundedActiveCampaigns})</span></div>
                <div className="flex justify-between"><span>Overspent / Bad URL</span><span>{audit.consistency.campaigns.overspentCampaigns} / {audit.consistency.campaigns.previewOrLocalCreativeUrls}</span></div>
                <div className="flex justify-between"><span>Websites Disetujui</span><span>{audit.consistency.websites.approvedWebsites} / {audit.consistency.websites.totalWebsites}</span></div>
                <div className="flex justify-between"><span>Ad Units Siap (Orphan)</span><span>{audit.consistency.adUnits.approvedSiteActiveUnits} / {audit.consistency.adUnits.totalUnits} ({audit.consistency.adUnits.orphanUnits})</span></div>
              </div>
            </div>
          </div>

          {/* 50 Neon Tables Inspector */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                Inspeksi 50 Tabel Neon PostgreSQL ({filteredTables.length} ditampilkan)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showOnlyNonEmpty}
                    onChange={(e) => setShowOnlyNonEmpty(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Hanya baris &gt; 0</span>
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    placeholder="Filter nama tabel..."
                    className="pl-8 pr-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="py-2 px-3.5 font-semibold">Nama Tabel</th>
                    <th className="py-2 px-3.5 font-semibold">Status</th>
                    <th className="py-2 px-3.5 font-semibold text-right">Baris</th>
                    <th className="py-2 px-3.5 font-semibold text-right">Kolom</th>
                    <th className="py-2 px-3.5 font-semibold text-right">Indeks</th>
                    <th className="py-2 px-3.5 font-semibold text-right">Foreign Key</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px] tabular-nums">
                  {filteredTables.map((tbl) => (
                    <tr key={tbl.tableName} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-1.5 px-3.5 text-slate-900 dark:text-slate-100">{tbl.tableName}</td>
                      <td className="py-1.5 px-3.5 font-sans">
                        <span className={tbl.exists ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-red-700 dark:text-red-400 font-semibold'}>
                          {tbl.exists ? 'Ada' : 'Hilang'}
                        </span>
                      </td>
                      <td className="py-1.5 px-3.5 text-right text-slate-700 dark:text-slate-300">{tbl.rowCount}</td>
                      <td className="py-1.5 px-3.5 text-right text-slate-700 dark:text-slate-300">{tbl.columnCount}</td>
                      <td className="py-1.5 px-3.5 text-right text-slate-700 dark:text-slate-300">{tbl.indexCount}</td>
                      <td className="py-1.5 px-3.5 text-right text-slate-700 dark:text-slate-300">{tbl.foreignKeyCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
