import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FileCheck2,
  FileJson,
  FolderArchive,
  Lock,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { auth, firebaseProjectMeta } from '../../lib/firebase';
import {
  clearBackupCheckpoint,
  FIRESTORE_COLLECTION_PLAN,
  loadBackupCheckpoint,
  PRIMARY_SUPER_ADMIN_EMAIL,
  runResumableFirestoreExport,
  verifySuperAdminFirestoreSession,
  type BackupCheckpointState,
  type CollectionExportStatus,
  type ExportedCollectionResult,
  type FullFirestoreExportBundle,
} from '../../lib/firestoreBackupExporter';
import {
  buildVerificationMarkdownReport,
  verifyLocalBackupJsonAndManifest,
  type FirestoreBackupVerificationReport,
  type VerificationCheckStatus,
} from '../../lib/firestoreBackupVerifier';

interface NeonNewEndpointRow {
  envVar: string;
  roleLabel: string;
  configured: boolean;
  maskedHost: string;
  database: string;
  connected: boolean;
  select1Ok: boolean;
  pgVersion: string;
  sslEnabled: boolean;
  sslMode: string;
  tableCount: number;
  totalRows: number;
  isEmptyClean: boolean;
  error?: string;
}

interface NeonNewStatusResponse {
  ok: boolean;
  checkedAt: string;
  readOnly: true;
  neonNew: NeonNewEndpointRow;
  relatedEndpoints: NeonNewEndpointRow[];
}

interface VaultSessionSummary {
  sessionId: string;
  folderName: string;
  finalized: boolean;
  createdAt: string;
  completedAt?: string;
  totalDocumentsExported: number;
  plannedPaths: number;
  exportedPaths: number;
  bundleSha256?: string;
  checksumVerified: boolean;
  actorEmail?: string;
}

interface LegacyPgBackupStatusResponse {
  ok: boolean;
  checkedAt: string;
  readOnly: true;
  secured: boolean;
  expectedTableCount: number;
  neonBackups: Array<{
    folderName: string;
    createdAt: string;
    manifestExists: boolean;
    branchesCount: number;
    tableCount: number;
    expectedTableCount: number;
    totalRows: number;
    walletLedgerRows: number;
    emailTemplatesRows: number;
    checksumsVerified: boolean;
    checksumMismatchCount: number;
  }>;
  legacyPlaceholders: Array<{
    folderName: string;
    files: Array<{ name: string; bytes: number; sha256: string; note: string }>;
  }>;
  recoveryPlan: {
    steps: string[];
  };
}

interface AdminFirestoreBackupSectionProps {
  getAdminAuthHeaders: () => Promise<Record<string, string>>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

function buildInitialRows(): ExportedCollectionResult[] {
  return FIRESTORE_COLLECTION_PLAN.map((p) => ({
    key: p.key,
    firestorePath: p.firestorePath,
    kind: p.kind,
    ruleMode: p.ruleMode,
    status: 'pending',
    documentCount: 0,
    duplicateIdsSkipped: 0,
    pagesFetched: 0,
    lastDocId: null,
    sha256: '',
  }));
}

export const AdminFirestoreBackupSection: React.FC<AdminFirestoreBackupSectionProps> = ({
  getAdminAuthHeaders,
  onNotify,
}) => {
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [gateResult, setGateResult] = useState<{
    checked: boolean;
    ok: boolean;
    uid: string;
    email: string;
    emailVerified: boolean;
    connectionOk: boolean;
    reason?: string;
  } | null>(null);
  const [gateChecking, setGateChecking] = useState(false);

  const [neonStatus, setNeonStatus] = useState<NeonNewStatusResponse | null>(null);
  const [neonLoading, setNeonLoading] = useState(false);
  const [neonError, setNeonError] = useState<string | null>(null);

  const [checkpoint, setCheckpoint] = useState<BackupCheckpointState | null>(() =>
    auth.currentUser ? loadBackupCheckpoint(auth.currentUser.uid) : null
  );
  const [rows, setRows] = useState<ExportedCollectionResult[]>(() => buildInitialRows());
  const [currentKey, setCurrentKey] = useState<string>('');
  const [exporting, setExporting] = useState(false);
  const [persistToServerVault, setPersistToServerVault] = useState(true);
  const [exportError, setExportError] = useState<string | null>(null);
  const [bundle, setBundle] = useState<FullFirestoreExportBundle | null>(null);

  const [vaultSessions, setVaultSessions] = useState<VaultSessionSummary[]>([]);
  const [vaultLoading, setVaultLoading] = useState(false);
  const [pathFilter, setPathFilter] = useState<'all' | 'non_empty' | 'limited'>('all');

  const [legacyPgStatus, setLegacyPgStatus] = useState<LegacyPgBackupStatusResponse | null>(null);
  const [legacyPgLoading, setLegacyPgLoading] = useState(false);

  const [verificationReport, setVerificationReport] = useState<FirestoreBackupVerificationReport | null>(null);
  const [vaultVerifyLoading, setVaultVerifyLoading] = useState(false);
  const [vaultVerifyMessage, setVaultVerifyMessage] = useState<string | null>(null);
  const [localBundleFile, setLocalBundleFile] = useState<File | null>(null);
  const [localManifestFile, setLocalManifestFile] = useState<File | null>(null);
  const [localVerifying, setLocalVerifying] = useState(false);

  const pauseRequestedRef = useRef(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFbUser(user);
      if (user) {
        const cp = loadBackupCheckpoint(user.uid);
        setCheckpoint(cp);
        if (cp?.completedKeys) {
          setRows(
            FIRESTORE_COLLECTION_PLAN.map((p) => cp.completedKeys[p.key] || {
              key: p.key,
              firestorePath: p.firestorePath,
              kind: p.kind,
              ruleMode: p.ruleMode,
              status: 'pending',
              documentCount: 0,
              duplicateIdsSkipped: 0,
              pagesFetched: 0,
              lastDocId: null,
              sha256: '',
            })
          );
        }
      } else {
        setCheckpoint(null);
      }
    });
    return () => unsub();
  }, []);

  const checkSuperAdminGate = async () => {
    setGateChecking(true);
    try {
      const res = await verifySuperAdminFirestoreSession();
      setGateResult({ checked: true, ...res });
      if (res.ok) {
        onNotify('success', `Sesi Super Admin terverifikasi (${res.email}) dan koneksi read-only Firestore aktif.`);
      } else {
        onNotify('error', res.reason || 'Verifikasi sesi Super Admin Firebase gagal.');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memverifikasi sesi Firestore Super Admin.');
    } finally {
      setGateChecking(false);
    }
  };

  const fetchNeonNewStatus = async () => {
    setNeonLoading(true);
    setNeonError(null);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/neon-new/status', {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || `Gagal memeriksa status Neon Baru (HTTP ${resp.status}).`);
      }
      setNeonStatus(data as NeonNewStatusResponse);
    } catch (err: any) {
      const msg = err?.message || 'Gagal memeriksa status DATABASE_URL_NEON_NEW.';
      setNeonError(msg);
    } finally {
      setNeonLoading(false);
    }
  };

  const fetchVaultSessions = async () => {
    setVaultLoading(true);
    try {
      const headers = await getAdminAuthHeaders();
      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      const resp = await fetch('/api/admin/firestore-backup/sessions', {
        method: 'GET',
        headers: {
          ...headers,
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        cache: 'no-store',
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || `Gagal memuat riwayat Vault Server (HTTP ${resp.status}).`);
      }
      setVaultSessions(Array.isArray(data.sessions) ? data.sessions : []);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memuat riwayat Vault Server.');
    } finally {
      setVaultLoading(false);
    }
  };

  const fetchLegacyPgBackupStatus = async () => {
    setLegacyPgLoading(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/legacy-pg-backup/status', {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.ok) {
        setLegacyPgStatus(data as LegacyPgBackupStatusResponse);
      }
    } catch {
      // ignore cleanly on unauth mount
    } finally {
      setLegacyPgLoading(false);
    }
  };

  const verifyVaultSession = async (sessionId?: string) => {
    setVaultVerifyLoading(true);
    setVaultVerifyMessage(null);
    try {
      const headers = await getAdminAuthHeaders();
      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      const qs = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
      const resp = await fetch(`/api/admin/firestore-backup/verify${qs}`, {
        method: 'GET',
        headers: {
          ...headers,
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        cache: 'no-store',
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || `Verifikasi Vault gagal (HTTP ${resp.status}).`);
      }
      if (!data.hasBackup) {
        setVaultVerifyMessage(data.message || 'Belum ada hasil ekspor Opsi 2B di Vault Server.');
        onNotify('info', data.message || 'Belum ada backup Firestore di Vault Server.');
      } else if (data.report) {
        setVerificationReport(data.report as FirestoreBackupVerificationReport);
        onNotify(
          data.report.overallStatus === 'FAIL' ? 'error' : 'success',
          `Verifikasi Vault selesai: ${data.report.summary.passCount}/10 PASS (${data.report.overallStatus}).`
        );
      }
    } catch (err: any) {
      const msg = err?.message || 'Gagal memverifikasi sesi Vault Backup Firestore.';
      setVaultVerifyMessage(msg);
      onNotify('error', msg);
    } finally {
      setVaultVerifyLoading(false);
    }
  };

  const handleRunLocalBundleVerification = async () => {
    if (!localBundleFile) {
      onNotify('error', 'Pilih file Full Backup JSON terlebih dahulu.');
      return;
    }
    setLocalVerifying(true);
    setVaultVerifyMessage(null);
    try {
      const bundleText = await localBundleFile.text();
      const manifestText = localManifestFile ? await localManifestFile.text() : undefined;
      const report = await verifyLocalBackupJsonAndManifest(bundleText, manifestText);
      setVerificationReport(report);
      onNotify(
        report.overallStatus === 'FAIL' ? 'error' : 'success',
        `Verifikasi file lokal selesai: ${report.summary.passCount} PASS · ${report.summary.warningCount} WARNING · ${report.summary.failCount} FAIL.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memverifikasi file backup JSON lokal.');
    } finally {
      setLocalVerifying(false);
    }
  };

  useEffect(() => {
    void fetchNeonNewStatus();
    void fetchLegacyPgBackupStatus();
  }, []);

  const handleStartOrResumeExport = async (resumeExisting: boolean) => {
    pauseRequestedRef.current = false;
    setExportError(null);
    setExporting(true);
    if (!resumeExisting && fbUser) {
      clearBackupCheckpoint(fbUser.uid);
      setCheckpoint(null);
      setRows(buildInitialRows());
      setBundle(null);
    }

    try {
      const res = await runResumableFirestoreExport(
        {
          getAuthHeaders: getAdminAuthHeaders,
          shouldPause: () => pauseRequestedRef.current,
          persistToServerVault,
          onProgress: (upd) => {
            setCurrentKey(upd.currentKey);
            setRows(upd.results);
          },
        },
        resumeExisting
      );

      if (fbUser) {
        setCheckpoint(loadBackupCheckpoint(fbUser.uid));
      }

      if (res.paused) {
        onNotify('info', 'Ekspor Firestore dijeda sementara. Checkpoint tersimpan dan dapat dilanjutkan kapan saja tanpa duplikasi.');
      } else if (res.bundle) {
        setBundle(res.bundle);
        setCheckpoint(null);
        onNotify(
          'success',
          `Ekspor read-only Firestore selesai: ${res.bundle.manifest.totals.totalDocumentsExported} dokumen diverifikasi SHA-256.`
        );
        try {
          const autoReport = await verifyLocalBackupJsonAndManifest(JSON.stringify(res.bundle));
          setVerificationReport(autoReport);
        } catch {
          // ignore auto-verify fallback
        }
        if (persistToServerVault) {
          void fetchVaultSessions();
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Ekspor Firestore read-only gagal dijalankan.';
      setExportError(msg);
      if (fbUser) {
        setCheckpoint(loadBackupCheckpoint(fbUser.uid));
      }
      onNotify('error', msg);
    } finally {
      setExporting(false);
      setCurrentKey('');
    }
  };

  const handlePauseExport = () => {
    pauseRequestedRef.current = true;
    onNotify('info', 'Permintaan jeda dikirim; proses berhenti aman setelah halaman aktif selesai.');
  };

  const handleResetCheckpoint = () => {
    if (fbUser) {
      clearBackupCheckpoint(fbUser.uid);
    }
    setCheckpoint(null);
    setRows(buildInitialRows());
    setBundle(null);
    setExportError(null);
    onNotify('info', 'Checkpoint ekspor browser direset.');
  };

  const downloadJsonFile = (filename: string, payload: unknown) => {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify('success', `${label} disalin ke clipboard.`);
    } catch {
      onNotify('error', `Gagal menyalin ${label}.`);
    }
  };

  const filteredRows = useMemo(() => {
    if (pathFilter === 'non_empty') {
      return rows.filter((r) => r.documentCount > 0);
    }
    if (pathFilter === 'limited') {
      return rows.filter(
        (r) => r.status === 'targeted_get_only' || r.status === 'partial_get_only' || r.status === 'permission_denied' || r.status === 'error'
      );
    }
    return rows;
  }, [rows, pathFilter]);

  const completedCount = rows.filter(
    (r) => r.status !== 'pending' && r.status !== 'running' && r.status !== 'paused'
  ).length;
  const totalDocsLive = rows.reduce((acc, r) => acc + r.documentCount, 0);

  const isPrimarySuperAdminEmail =
    String(fbUser?.email || '').trim().toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL;
  const sessionReady = Boolean(fbUser && fbUser.emailVerified && (gateResult?.ok || isPrimarySuperAdminEmail));

  const renderCollectionStatusBadge = (status: CollectionExportStatus) => {
    switch (status) {
      case 'exported':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>exported</span>
          </span>
        );
      case 'empty':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap">
            <span>empty (0)</span>
          </span>
        );
      case 'targeted_get_only':
      case 'partial_get_only':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{status}</span>
          </span>
        );
      case 'permission_denied':
      case 'error':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 dark:text-red-400 whitespace-nowrap">
            <XCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{status}</span>
          </span>
        );
      case 'running':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400 whitespace-nowrap">
            <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
            <span>reading...</span>
          </span>
        );
      case 'paused':
        return <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">paused</span>;
      default:
        return <span className="text-[11px] text-slate-400">pending</span>;
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <FolderArchive className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Tahap 1 Audit &amp; Ekspor Backup Firestore (Opsi 2B — Zero-IAM Super Admin)
            </h3>
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
              READ-ONLY · NO MIGRATION
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Mengekspor 34 jalur Firestore (<span className="font-mono">{firebaseProjectMeta.projectId}</span> /{' '}
            <span className="font-mono">{firebaseProjectMeta.firestoreDatabaseId}</span>) melalui sesi login Firebase
            Super Admin dan memeriksa kesiapan <span className="font-mono">DATABASE_URL_NEON_NEW</span> tanpa
            mengubah Firebase, Neon, Prisma, atau Production.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={gateChecking}
            onClick={() => void checkSuperAdminGate()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer disabled:opacity-60"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{gateChecking ? 'Memeriksa Sesi...' : 'Uji Sesi Super Admin'}</span>
          </button>
          <button
            type="button"
            disabled={neonLoading}
            onClick={() => void fetchNeonNewStatus()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer disabled:opacity-60"
          >
            <Database className={`w-3.5 h-3.5 ${neonLoading ? 'animate-spin' : ''}`} />
            <span>{neonLoading ? 'Memeriksa Neon...' : 'Cek Neon Baru'}</span>
          </button>
        </div>
      </div>

      {/* Super Admin Gate Status + Neon Baru Status */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Card 1: Firebase Super Admin Session Gate */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {sessionReady ? (
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              )}
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Gerbang Sesi Firebase Super Admin (Zero-IAM)
              </span>
            </div>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                sessionReady
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
              }`}
            >
              {sessionReady ? 'SIAP EKSPOR' : 'TERKUNCI'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px] text-slate-700 dark:text-slate-300">
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500">Email Aktif</div>
              <div className="font-semibold truncate mt-0.5">{fbUser?.email || 'Belum login Firebase'}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500">UID &amp; Email Verified</div>
              <div className="font-semibold truncate mt-0.5">
                {fbUser ? `${fbUser.uid.slice(0, 14)}... · ${fbUser.emailVerified ? 'Verified' : 'Unverified'}` : '—'}
              </div>
            </div>
          </div>

          {!sessionReady && (
            <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-300">
              {gateResult?.reason ||
                `Masuk ke aplikasi menggunakan akun Firebase Auth Super Admin (${PRIMARY_SUPER_ADMIN_EMAIL} dengan email terverifikasi) atau akun yang terdaftar pada koleksi admins/{uid} dengan role super_admin untuk membuka ekspor Firestore.`}
            </div>
          )}

          {gateResult?.checked && gateResult.ok && (
            <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-[11px] text-emerald-800 dark:text-emerald-300">
              Pembacaan server Firestore terverifikasi (`getDocFromServer` sukses) sebagai Super Admin{' '}
              <span className="font-mono font-semibold">{gateResult.email}</span>.
            </div>
          )}
        </div>

        {/* Card 2: Neon Baru (DATABASE_URL_NEON_NEW) Read-Only Status */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Status Read-Only Neon Baru (<span className="font-mono">DATABASE_URL_NEON_NEW</span>)
              </span>
            </div>
            {neonStatus?.neonNew && (
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  neonStatus.neonNew.isEmptyClean
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                    : neonStatus.neonNew.connected
                    ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                    : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800'
                }`}
              >
                {neonStatus.neonNew.isEmptyClean
                  ? 'CONNECTED · KOSONG BERSIH'
                  : neonStatus.neonNew.connected
                  ? 'CONNECTED · ADA OBJEK'
                  : 'DISCONNECTED'}
              </span>
            )}
          </div>

          {neonError && (
            <div className="p-2.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-[11px] text-red-700 dark:text-red-300">
              {neonError}
            </div>
          )}

          {neonStatus?.neonNew && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] text-slate-500">Host (Masked)</div>
                  <div className="font-semibold truncate mt-0.5">{neonStatus.neonNew.maskedHost}</div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] text-slate-500">DB &amp; SSL</div>
                  <div className="font-semibold truncate mt-0.5">
                    {neonStatus.neonNew.database} · {neonStatus.neonNew.sslEnabled ? neonStatus.neonNew.sslMode : 'no-ssl'}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] text-slate-500">SELECT 1 / Versi</div>
                  <div className="font-semibold truncate mt-0.5">
                    {neonStatus.neonNew.select1Ok ? 'OK' : 'FAIL'} · {neonStatus.neonNew.pgVersion.replace('PostgreSQL ', 'PG ')}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] text-slate-500">Tabel / Baris</div>
                  <div className="font-semibold tabular-nums mt-0.5">
                    {neonStatus.neonNew.tableCount} tabel · {neonStatus.neonNew.totalRows} baris
                  </div>
                </div>
              </div>

              <div className="space-y-1 text-[11px]">
                {neonStatus.relatedEndpoints.map((ep) => (
                  <div
                    key={ep.envVar}
                    className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-800 dark:text-slate-200">{ep.envVar}</span>
                      <span className="text-slate-500">{ep.maskedHost}</span>
                    </div>
                    <div className={ep.connected ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                      {ep.connected ? `OK (${ep.tableCount} tbl / ${ep.totalRows} rows)` : ep.error || 'Disconnected'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Legacy 55-Table PG Backup Audit & Recovery Plan Card */}
      <div
        className={`p-4 rounded-xl border text-xs space-y-3 ${
          legacyPgStatus?.secured
            ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20'
            : 'border-red-200 dark:border-red-900/70 bg-red-50/50 dark:bg-red-950/20'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldAlert
              className={`w-4 h-4 shrink-0 ${
                legacyPgStatus?.secured ? 'text-emerald-600' : 'text-red-600'
              }`}
            />
            <span>Status Backup PostgreSQL Lama (55 Tabel · wallet_ledger &amp; 65 email_templates)</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                legacyPgStatus?.secured
                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                  : 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300'
              }`}
            >
              {legacyPgStatus?.secured
                ? 'TERVERIFIKASI (55/55 TABEL)'
                : 'BELUM DIAMANKAN (0/55 TABEL)'}
            </span>
            <button
              type="button"
              disabled={legacyPgLoading}
              onClick={() => void fetchLegacyPgBackupStatus()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3 h-3 ${legacyPgLoading ? 'animate-spin' : ''}`} />
              <span>Cek PG 55 Tabel</span>
            </button>
          </div>
        </div>

        <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
          {legacyPgStatus?.secured
            ? 'Dump 55 tabel PostgreSQL lama beserta manifest SHA-256 sudah tersimpan dan lolos verifikasi checksum.'
            : 'Belum ditemukan arsip neon_backup_* (db:backup) maupun file .sql/.dump di server karena DATABASE_URL dan DATABASE_URL_PREVIEW masih gagal autentikasi (28P01) serta DEVELOPMENT mencapai batas kuota.'}
        </p>

        {legacyPgStatus?.legacyPlaceholders && legacyPgStatus.legacyPlaceholders.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
              Arsip Historis di Disk (Bukan Backup Lengkap):
            </div>
            {legacyPgStatus.legacyPlaceholders.map((ph) => (
              <div
                key={ph.folderName}
                className="p-2.5 rounded-lg bg-white/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1"
              >
                <div className="font-mono text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  {ph.folderName}
                </div>
                {ph.files.map((f) => (
                  <div
                    key={f.name}
                    className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-600 dark:text-slate-400"
                  >
                    <span>
                      {f.name} ({f.bytes.toLocaleString('id-ID')} bytes · SHA-256 {f.sha256.slice(0, 12)}...)
                    </span>
                    <span className="font-sans text-amber-700 dark:text-amber-400">{f.note}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        {!legacyPgStatus?.secured && (
          <div className="p-2.5 rounded-lg bg-white/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="text-[11px] font-semibold text-slate-900 dark:text-white">
              Jalur Pemulihan Wajib PG 55 Tabel (Tanpa Mengubah Neon Baru / Prisma):
            </div>
            <ol className="list-decimal pl-4 text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
              {(legacyPgStatus?.recoveryPlan?.steps || [
                'Reset sandi role neondb_owner / shortlinku_owner di Neon Console (shortlinku-production).',
                'Perbarui Secrets DATABASE_URL (dan DATABASE_URL_PREVIEW bila diperlukan).',
                'Jalankan npm run db:backup untuk mengekspor 55 tabel + SHA-256 ke data/backups/neon_backup_*.',
                'Klik "Cek PG 55 Tabel" hingga status berubah menjadi TERVERIFIKASI sebelum menyetujui Tahap 2.',
              ]).map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>
          </div>
        )}
      </div>

      {/* Exporter Controls Bar */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-bold text-slate-900 dark:text-white">
              Kontrol Ekspor Read-Only &amp; Checkpoint Resumable
            </div>
            <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={persistToServerVault}
                disabled={exporting}
                onChange={(e) => setPersistToServerVault(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>
                Simpan hasil tiap koleksi ke Vault Server terverifikasi SHA-256 (
                <span className="font-mono">data/backups/firestore_backup_*</span>)
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {checkpoint && !exporting && (
              <button
                type="button"
                onClick={() => void handleStartOrResumeExport(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  Lanjutkan Checkpoint ({Object.keys(checkpoint.completedKeys).length}/{FIRESTORE_COLLECTION_PLAN.length})
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleStartOrResumeExport(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{exporting ? `Mengekspor (${currentKey || '...'})` : 'Mulai Ekspor Read-Only Baru'}</span>
            </button>
            {exporting && (
              <button
                type="button"
                onClick={handlePauseExport}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>Jeda</span>
              </button>
            )}
            <button
              type="button"
              disabled={exporting}
              onClick={handleResetCheckpoint}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-60"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Checkpoint</span>
            </button>
            <button
              type="button"
              disabled={vaultLoading}
              onClick={() => void fetchVaultSessions()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${vaultLoading ? 'animate-spin' : ''}`} />
              <span>Riwayat Vault</span>
            </button>
          </div>
        </div>

        {/* Progress Bar & Summary Strip */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-300">
            <span>
              Progres Jalur: {completedCount} / {FIRESTORE_COLLECTION_PLAN.length}
            </span>
            <span>Total Dokumen Terbaca (Deduplicated): {totalDocsLive.toLocaleString('id-ID')}</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all duration-300"
              style={{ width: `${Math.round((completedCount / FIRESTORE_COLLECTION_PLAN.length) * 100)}%` }}
            />
          </div>
        </div>

        {exportError && (
          <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {exportError}
          </div>
        )}

        {bundle && (
          <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/20 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-0.5 text-xs">
              <div className="font-bold text-emerald-800 dark:text-emerald-300">
                Bundle Ekspor Lengkap &amp; Terverifikasi SHA-256 ({bundle.manifest.totals.totalDocumentsExported} dokumen)
              </div>
              <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 break-all">
                Bundle SHA-256: {bundle.manifest.totals.bundleSha256}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  downloadJsonFile(`shortlinku-firestore-manifest-${bundle.manifest.sessionId}.json`, bundle.manifest)
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-xs font-semibold text-emerald-800 dark:text-emerald-300 cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5" />
                <span>Unduh Manifest SHA-256</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadJsonFile(`shortlinku-firestore-bundle-${bundle.manifest.sessionId}.json`, bundle)
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh Full Backup JSON</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Integrity, Financial Totals & Limitations Panel */}
      {bundle && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="font-bold text-slate-900 dark:text-white">Integritas Pengguna &amp; Relasi</div>
            <div className="space-y-1 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
              <div className="flex justify-between">
                <span>Total Users</span>
                <span>{bundle.manifest.integrity.totalUsers}</span>
              </div>
              <div className="flex justify-between">
                <span>Private Info Ada / Hilang</span>
                <span>
                  {bundle.manifest.integrity.usersWithPrivateInfo} / {bundle.manifest.integrity.usersMissingPrivateInfo}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Duplikat Email / RefCode / Slug</span>
                <span>
                  {bundle.manifest.integrity.duplicateEmails} / {bundle.manifest.integrity.duplicateReferralCodes} /{' '}
                  {bundle.manifest.integrity.duplicateShortLinkSlugs}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Orphan Links (Short / Direct)</span>
                <span>
                  {bundle.manifest.integrity.orphanShortLinks} / {bundle.manifest.integrity.orphanDirectLinks}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Orphan Sites / Units / Campaigns</span>
                <span>
                  {bundle.manifest.integrity.orphanWebsites} / {bundle.manifest.integrity.orphanPublisherAdUnits} /{' '}
                  {bundle.manifest.integrity.orphanAdCampaigns}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Orphan Withdraw / Topup / KYC</span>
                <span>
                  {bundle.manifest.integrity.orphanWithdrawals} / {bundle.manifest.integrity.orphanTopups} /{' '}
                  {bundle.manifest.integrity.orphanIdentityVerifications}
                </span>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="font-bold text-slate-900 dark:text-white">Total Finansial Aktual (Tanpa Pembulatan)</div>
            <div className="space-y-1 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
              <div className="flex justify-between">
                <span>sumAvailableBalance</span>
                <span>${bundle.manifest.integrity.financialTotals.sumAvailableBalance}</span>
              </div>
              <div className="flex justify-between">
                <span>sumPendingBalance</span>
                <span>${bundle.manifest.integrity.financialTotals.sumPendingBalance}</span>
              </div>
              <div className="flex justify-between">
                <span>sumAdvertiserBalance</span>
                <span>${bundle.manifest.integrity.financialTotals.sumAdvertiserBalance}</span>
              </div>
              <div className="flex justify-between">
                <span>sumPromoCreditBalance</span>
                <span>${bundle.manifest.integrity.financialTotals.sumPromoCreditBalance}</span>
              </div>
              <div className="flex justify-between">
                <span>sumTotalPaid / sumTotalEarnings</span>
                <span>
                  ${bundle.manifest.integrity.financialTotals.sumTotalPaid} / $
                  {bundle.manifest.integrity.financialTotals.sumTotalEarnings}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Withdrawals ({bundle.manifest.integrity.financialTotals.withdrawalsCount})</span>
                <span>${bundle.manifest.integrity.financialTotals.withdrawalsTotalAmount}</span>
              </div>
              <div className="flex justify-between">
                <span>Topups ({bundle.manifest.integrity.financialTotals.topupsCount})</span>
                <span>${bundle.manifest.integrity.financialTotals.topupsTotalUsd}</span>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/40 dark:bg-amber-950/20 space-y-2">
            <div className="font-bold text-amber-900 dark:text-amber-300">Batasan Opsi 2B &amp; Firebase Auth</div>
            <p className="text-[11px] text-amber-900/90 dark:text-amber-200 leading-relaxed">
              {bundle.manifest.integrity.firebaseAuthLimitation.reason}
            </p>
            <div className="p-2 rounded bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 font-mono text-[10px] break-all">
              {bundle.manifest.integrity.firebaseAuthLimitation.recommendedLocalCliAudit}
            </div>
            {bundle.manifest.integrity.collectionsWithoutAllowList.length > 0 && (
              <div className="text-[11px] text-amber-900 dark:text-amber-300">
                <div className="font-semibold">Koleksi dengan batasan allow get/list:</div>
                <ul className="list-disc pl-4 font-mono text-[10px] mt-0.5 space-y-0.5">
                  {bundle.manifest.integrity.collectionsWithoutAllowList.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Live Table of All 34 Firestore Paths */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-900 dark:text-white">
            Manifest 34 Jalur Firestore ({filteredRows.length} ditampilkan)
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'non_empty', 'limited'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setPathFilter(tab)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                  pathFilter === tab
                    ? 'bg-slate-900 dark:bg-blue-700 text-white border-transparent'
                    : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {tab === 'all' ? 'Semua (34)' : tab === 'non_empty' ? 'Ada Dokumen' : 'Terbatas / Error'}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-96 overflow-x-auto overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="py-2 px-3 font-semibold">Firestore Path</th>
                <th className="py-2 px-3 font-semibold">Mode Rules</th>
                <th className="py-2 px-3 font-semibold">Status</th>
                <th className="py-2 px-3 font-semibold text-right">Dokumen</th>
                <th className="py-2 px-3 font-semibold text-right">Skip Dup</th>
                <th className="py-2 px-3 font-semibold">SHA-256</th>
                <th className="py-2 px-3 font-semibold">Catatan Batasan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
              {filteredRows.map((row) => (
                <tr key={row.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 align-top">
                  <td className="py-2 px-3 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {row.firestorePath}
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {row.ruleMode}
                  </td>
                  <td className="py-2 px-3">{renderCollectionStatusBadge(row.status)}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {row.documentCount}
                    {row.subcollectionParentCount !== undefined && (
                      <span className="text-[10px] text-slate-400 ml-1">/{row.subcollectionParentCount}</span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {row.duplicateIdsSkipped}
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {row.sha256 ? (
                      <button
                        type="button"
                        onClick={() => void handleCopyText(row.sha256, `SHA-256 ${row.key}`)}
                        className="inline-flex items-center gap-1 hover:text-blue-600 cursor-pointer"
                        title={row.sha256}
                      >
                        <span>{row.sha256.slice(0, 12)}...</span>
                        <Copy className="w-3 h-3" />
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-2 px-3 text-slate-600 dark:text-slate-400 max-w-xs">
                    {row.limitationNote || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Vault Sessions History Table */}
      {vaultSessions.length > 0 && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white">
            Riwayat Sesi Vault Server (<span className="font-mono">data/backups/firestore_backup_*</span>)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <th className="py-2 px-3 font-semibold">Folder Sesi</th>
                  <th className="py-2 px-3 font-semibold">Status</th>
                  <th className="py-2 px-3 font-semibold text-right">Dokumen</th>
                  <th className="py-2 px-3 font-semibold">Super Admin</th>
                  <th className="py-2 px-3 font-semibold">Bundle SHA-256</th>
                  <th className="py-2 px-3 font-semibold text-right">Aksi Verifikasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
                {vaultSessions.map((s) => (
                  <tr key={s.folderName}>
                    <td className="py-2 px-3">{s.folderName}</td>
                    <td className="py-2 px-3 font-sans">
                      {s.finalized ? (
                        <span className={s.checksumVerified ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-red-700 font-semibold'}>
                          {s.checksumVerified ? 'Finalized & Verified' : 'Checksum Mismatch'}
                        </span>
                      ) : (
                        <span className="text-amber-600 font-semibold">Partial ({s.exportedPaths} files)</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">{s.totalDocumentsExported}</td>
                    <td className="py-2 px-3">{s.actorEmail || '—'}</td>
                    <td className="py-2 px-3">
                      {s.bundleSha256 ? `${s.bundleSha256.slice(0, 16)}...` : '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-sans">
                      <button
                        type="button"
                        disabled={vaultVerifyLoading}
                        onClick={() => void verifyVaultSession(s.sessionId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold hover:border-blue-500 cursor-pointer disabled:opacity-60"
                      >
                        <FileCheck2 className="w-3 h-3" />
                        <span>Verifikasi 10 Poin</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 10-Point Verification Center (Vault Server + Local JSON/Manifest Upload) */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                Pusat Verifikasi Backup Firestore (10 Kriteria Audit — Vault Server &amp; Upload JSON Lokal)
              </h4>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Memverifikasi checksum SHA-256 Full Backup JSON dan Manifest, menghitung koleksi/subcollection/dokumen, mendeteksi duplikat checkpoint, dan mengecek cakupan <span className="font-mono">users/{'{uid}'}/private/info</span> tanpa memodifikasi database mana pun.
            </p>
          </div>
          <button
            type="button"
            disabled={vaultVerifyLoading}
            onClick={() => void verifyVaultSession()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-60"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>{vaultVerifyLoading ? 'Memverifikasi Vault...' : 'Verifikasi Sesi Vault Terakhir'}</span>
          </button>
        </div>

        {/* Local Bundle + Manifest Upload Verifier */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/30 border border-slate-200 dark:border-slate-800 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
              1. File Full Backup JSON (Wajib)
            </label>
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => setLocalBundleFile(e.target.files?.[0] || null)}
              className="w-full text-[11px] text-slate-600 dark:text-slate-300 file:mr-2 file:py-1.5 file:px-2.5 file:rounded-md file:border file:border-slate-300 dark:file:border-slate-700 file:bg-white dark:file:bg-slate-900 file:text-[11px] file:font-semibold cursor-pointer"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
              2. File Manifest SHA-256 Terpisah (Opsional)
            </label>
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => setLocalManifestFile(e.target.files?.[0] || null)}
              className="w-full text-[11px] text-slate-600 dark:text-slate-300 file:mr-2 file:py-1.5 file:px-2.5 file:rounded-md file:border file:border-slate-300 dark:file:border-slate-700 file:bg-white dark:file:bg-slate-900 file:text-[11px] file:font-semibold cursor-pointer"
            />
          </div>
          <button
            type="button"
            disabled={!localBundleFile || localVerifying}
            onClick={() => void handleRunLocalBundleVerification()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{localVerifying ? 'Menghitung SHA-256...' : 'Verifikasi File Backup Lokal'}</span>
          </button>
        </div>

        {vaultVerifyMessage && (
          <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
            {vaultVerifyMessage}
          </div>
        )}

        {verificationReport && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 text-xs">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-900 dark:text-white">
                    Hasil Verifikasi ({verificationReport.sourceType === 'server_vault' ? 'Vault Server' : 'File Upload Lokal'})
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                      verificationReport.overallStatus === 'PASS'
                        ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                        : verificationReport.overallStatus === 'WARNING'
                        ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                        : 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300'
                    }`}
                  >
                    {verificationReport.overallStatus} · {verificationReport.summary.passCount}/10 PASS
                  </span>
                </div>
                <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400 break-all">
                  Session: {verificationReport.sessionId} · Computed SHA-256: {verificationReport.bundleSha256Computed || '—'}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyText(buildVerificationMarkdownReport(verificationReport), 'Laporan Verifikasi Markdown')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>Salin Markdown</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadJsonFile(
                      `shortlinku-backup-verification-${verificationReport.sessionId}.json`,
                      verificationReport
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>Unduh Laporan JSON</span>
                </button>
              </div>
            </div>

            {/* 10 Checks Table */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="py-2 px-3 font-semibold w-10">#</th>
                    <th className="py-2 px-3 font-semibold">Kriteria Verifikasi</th>
                    <th className="py-2 px-3 font-semibold">Status</th>
                    <th className="py-2 px-3 font-semibold">Bukti Aktual</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
                  {verificationReport.checks.map((chk) => (
                    <tr key={chk.id}>
                      <td className="py-2 px-3 font-mono text-slate-500">{chk.number}</td>
                      <td className="py-2 px-3 font-semibold text-slate-900 dark:text-slate-100">{chk.title}</td>
                      <td className="py-2 px-3 font-bold">
                        <span
                          className={
                            chk.status === 'PASS'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : chk.status === 'WARNING'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                          }
                        >
                          {chk.status}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{chk.evidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 4-Category Access Matrix Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px]">
              <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20">
                <div className="font-bold text-emerald-800 dark:text-emerald-300">
                  Berhasil Penuh ({verificationReport.categories.succeeded.length})
                </div>
                <div className="font-mono text-[10px] text-slate-600 dark:text-slate-400 mt-1 break-words">
                  {verificationReport.categories.succeeded.map((c) => `${c.firestorePath} (${c.actualCount})`).join(', ') || '—'}
                </div>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30">
                <div className="font-bold text-slate-800 dark:text-slate-200">
                  Kosong / 0 Dokumen ({verificationReport.categories.empty.length})
                </div>
                <div className="font-mono text-[10px] text-slate-600 dark:text-slate-400 mt-1 break-words">
                  {verificationReport.categories.empty.map((c) => c.firestorePath).join(', ') || '—'}
                </div>
              </div>
              <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/40 dark:bg-amber-950/20">
                <div className="font-bold text-amber-800 dark:text-amber-300">
                  Hanya allow get / Parsial ({verificationReport.categories.getOnlyOrPartial.length})
                </div>
                <div className="font-mono text-[10px] text-slate-600 dark:text-slate-400 mt-1 break-words">
                  {verificationReport.categories.getOnlyOrPartial.map((c) => `${c.firestorePath} (${c.actualCount})`).join(', ') || '—'}
                </div>
              </div>
              <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50/40 dark:bg-red-950/20">
                <div className="font-bold text-red-800 dark:text-red-300">
                  Ditolak / Error ({verificationReport.categories.permissionDeniedOrFailed.length})
                </div>
                <div className="font-mono text-[10px] text-slate-600 dark:text-slate-400 mt-1 break-words">
                  {verificationReport.categories.permissionDeniedOrFailed.map((c) => c.firestorePath).join(', ') || '—'}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
