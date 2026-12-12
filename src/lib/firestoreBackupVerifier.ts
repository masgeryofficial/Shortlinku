import {
  FIRESTORE_COLLECTION_PLAN,
  sha256Hex,
  type CollectionExportStatus,
  type ExportedCollectionResult,
  type FirestoreBackupManifest,
} from './firestoreBackupExporter';

export type VerificationCheckStatus = 'PASS' | 'FAIL' | 'WARNING';

export interface BackupVerificationCheck {
  number: number;
  id: string;
  title: string;
  status: VerificationCheckStatus;
  evidence: string;
  detail?: string;
}

export interface VerifiedCollectionDetail {
  key: string;
  firestorePath: string;
  kind: string;
  ruleMode: string;
  status: CollectionExportStatus;
  manifestCount: number;
  actualCount: number;
  duplicateCount: number;
  manifestSha256: string;
  computedSha256: string;
  checksumMatch: boolean;
  limitationNote?: string;
}

export interface FirestoreBackupVerificationReport {
  verifiedAt: string;
  sourceType: 'local_upload' | 'server_vault';
  readOnly: true;
  sessionId: string;
  overallStatus: VerificationCheckStatus;
  fileSizeBytes: number;
  bundleSha256Expected: string;
  bundleSha256Computed: string;
  bundleSha256Match: boolean;
  standaloneManifestMatch: boolean | null;
  summary: {
    passCount: number;
    warningCount: number;
    failCount: number;
    plannedPaths: number;
    exportedPaths: number;
    emptyPaths: number;
    limitedGetOnlyPaths: number;
    partialGetOnlyPaths: number;
    permissionDeniedPaths: number;
    errorPaths: number;
    totalDocuments: number;
    totalTopLevelDocs: number;
    totalSubcollectionDocs: number;
    totalDuplicates: number;
    usersCount: number;
    usersPrivateInfoCount: number;
    usersMissingPrivateInfoCount: number;
  };
  categories: {
    succeeded: VerifiedCollectionDetail[];
    empty: VerifiedCollectionDetail[];
    getOnlyOrPartial: VerifiedCollectionDetail[];
    permissionDeniedOrFailed: VerifiedCollectionDetail[];
  };
  collections: VerifiedCollectionDetail[];
  checks: BackupVerificationCheck[];
  integrity: {
    financialTotals: Record<string, number> | null;
    collectionsWithoutAllowList: string[];
    firebaseAuthLimitation: {
      authListUsersAvailable: false;
      reason: string;
      coveredViaFirestoreUsers: number;
      recommendedLocalCliAudit: string;
    } | null;
  };
}

function stableNormalize(val: unknown): unknown {
  if (val === null || val === undefined) return null;
  if (typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map((item) => stableNormalize(item));
  const obj = val as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(obj).sort()) {
    if (obj[k] !== undefined) out[k] = stableNormalize(obj[k]);
  }
  return out;
}

export async function verifyLocalBackupJsonAndManifest(
  fullBundleText: string,
  standaloneManifestText?: string
): Promise<FirestoreBackupVerificationReport> {
  const fileSizeBytes = new TextEncoder().encode(fullBundleText || '').length;
  const nowIso = new Date().toISOString();

  let parsedBundle: any = null;
  let bundleParseError = '';
  try {
    parsedBundle = JSON.parse(fullBundleText);
  } catch (err: any) {
    bundleParseError = err?.message || 'JSON Full Backup tidak dapat diparsing.';
  }

  let standaloneManifest: FirestoreBackupManifest | null = null;
  let standaloneParseError = '';
  if (standaloneManifestText && standaloneManifestText.trim().length > 0) {
    try {
      standaloneManifest = JSON.parse(standaloneManifestText);
    } catch (err: any) {
      standaloneParseError = err?.message || 'JSON Manifest SHA-256 tidak dapat diparsing.';
    }
  }

  if (bundleParseError || !parsedBundle || typeof parsedBundle !== 'object') {
    return buildFatalParseReport(
      nowIso,
      fileSizeBytes,
      bundleParseError || 'Isi file bukan objek JSON backup yang valid.',
      standaloneParseError
    );
  }

  // Detect empty legacy snapshot `{}` explicitly (anti-false-positive check #1 & #8)
  const isEmptyLegacySnapshot =
    Object.keys(parsedBundle).length === 0 ||
    (!parsedBundle.manifest && !parsedBundle.collectionsData);

  if (isEmptyLegacySnapshot) {
    return buildFatalParseReport(
      nowIso,
      fileSizeBytes,
      'File JSON ini tidak memiliki struktur Full Backup Opsi 2B (`manifest` & `collectionsData`), atau merupakan snapshot kosong `{}` (`2` byte). Jalankan "Mulai Ekspor Read-Only Baru" di Admin Panel terlebih dahulu.',
      standaloneParseError
    );
  }

  const manifest: Partial<FirestoreBackupManifest> = parsedBundle.manifest || {};
  const collectionsData: Record<string, any[]> = parsedBundle.collectionsData || {};
  const manifestColsMap = new Map<string, ExportedCollectionResult>();
  if (Array.isArray(manifest.collections)) {
    for (const c of manifest.collections) {
      if (c?.key) manifestColsMap.set(String(c.key), c);
    }
  }

  let standaloneManifestMatch: boolean | null = null;
  if (standaloneManifestText && standaloneManifestText.trim().length > 0) {
    if (standaloneParseError || !standaloneManifest?.totals?.bundleSha256) {
      standaloneManifestMatch = false;
    } else {
      standaloneManifestMatch =
        standaloneManifest.totals.bundleSha256 === manifest.totals?.bundleSha256 &&
        standaloneManifest.sessionId === manifest.sessionId;
    }
  }

  const details: VerifiedCollectionDetail[] = [];
  let totalDuplicates = 0;
  let allRecordsReadable = true;

  for (const plan of FIRESTORE_COLLECTION_PLAN) {
    const mCol = manifestColsMap.get(plan.key);
    const recordsRaw = collectionsData[plan.key];
    const records = Array.isArray(recordsRaw) ? recordsRaw : [];
    if (collectionsData[plan.key] !== undefined && !Array.isArray(recordsRaw)) {
      allRecordsReadable = false;
    }

    const seenPaths = new Set<string>();
    const seenIds = new Set<string>();
    let duplicateCount = 0;

    for (const rec of records) {
      if (!rec || typeof rec !== 'object' || typeof rec._docId !== 'string' || typeof rec.data !== 'object') {
        allRecordsReadable = false;
      }
      const pKey = String(rec?._path || `${plan.firestorePath}/${rec?._docId || ''}`);
      let pathWasDup = false;
      if (seenPaths.has(pKey)) {
        duplicateCount += 1;
        pathWasDup = true;
      } else {
        seenPaths.add(pKey);
      }
      if (plan.kind !== 'subcollection_per_ticket') {
        const idKey = String(rec?._docId || '');
        if (idKey && seenIds.has(idKey)) {
          if (!pathWasDup) duplicateCount += 1;
        } else if (idKey) {
          seenIds.add(idKey);
        }
      }
    }
    totalDuplicates += duplicateCount;

    const rawSerialized = JSON.stringify(records);
    let computedSha256 = await sha256Hex(rawSerialized);
    const manifestSha256 = String(mCol?.sha256 || '');

    if (manifestSha256 && computedSha256 !== manifestSha256) {
      // Fallback: check canonical key-sorted serialization (in case JSON was formatted/re-keyed)
      const normalizedOrdered = [...records]
        .sort((a, b) => String(a?._path || a?._docId || '').localeCompare(String(b?._path || b?._docId || '')))
        .map((r) => ({
          _docId: r._docId,
          _path: r._path,
          data: stableNormalize(r.data),
        }));
      const normSha = await sha256Hex(JSON.stringify(normalizedOrdered));
      if (normSha === manifestSha256) {
        computedSha256 = normSha;
      }
    }

    const status: CollectionExportStatus = mCol?.status || (records.length > 0 ? 'exported' : 'empty');
    const manifestCount = Number(mCol?.documentCount ?? records.length);
    const checksumMatch = Boolean(manifestSha256) && computedSha256 === manifestSha256 && manifestCount === records.length;

    details.push({
      key: plan.key,
      firestorePath: plan.firestorePath,
      kind: plan.kind,
      ruleMode: plan.ruleMode,
      status,
      manifestCount,
      actualCount: records.length,
      duplicateCount,
      manifestSha256,
      computedSha256,
      checksumMatch,
      limitationNote: mCol?.limitationNote,
    });
  }

  const bundleCanonical = JSON.stringify(
    details.map((d) => ({
      key: d.key,
      sha256: d.computedSha256,
      documentCount: d.actualCount,
    }))
  );
  const bundleSha256Computed = await sha256Hex(bundleCanonical);
  const bundleSha256Expected = String(manifest.totals?.bundleSha256 || '');
  const bundleSha256Match =
    Boolean(bundleSha256Expected) &&
    bundleSha256Expected === bundleSha256Computed &&
    details.every((d) => d.checksumMatch) &&
    standaloneManifestMatch !== false;

  const usersArr = Array.isArray(collectionsData.users) ? collectionsData.users : [];
  const privArr = Array.isArray(collectionsData.users_private_info) ? collectionsData.users_private_info : [];
  const privSet = new Set(privArr.map((p: any) => String(p?._docId || '')));
  const usersWithPriv = usersArr.filter((u: any) => privSet.has(String(u?._docId || ''))).length;
  const usersMissingPriv = Math.max(0, usersArr.length - usersWithPriv);

  const succeeded = details.filter((d) => d.status === 'exported');
  const empty = details.filter((d) => d.status === 'empty');
  const getOnlyOrPartial = details.filter((d) => d.status === 'targeted_get_only' || d.status === 'partial_get_only');
  const permissionDeniedOrFailed = details.filter((d) => d.status === 'permission_denied' || d.status === 'error');

  const totalDocuments = details.reduce((acc, d) => acc + d.actualCount, 0);
  const totalSubcollectionDocs = details
    .filter((d) => d.kind === 'subcollection_per_user' || d.kind === 'subcollection_per_ticket')
    .reduce((acc, d) => acc + d.actualCount, 0);
  const totalTopLevelDocs = totalDocuments - totalSubcollectionDocs;

  // Check #8: Zero-fabrication verification
  const limitedWithoutNotes = details.filter(
    (d) =>
      (d.status === 'targeted_get_only' || d.status === 'partial_get_only' || d.status === 'permission_denied') &&
      !d.limitationNote
  );
  const deniedWithDocs = details.filter((d) => d.status === 'permission_denied' && d.actualCount > 0);
  const zeroFabricationOk =
    Boolean(manifest.exporterMode === 'option_2b_zero_iam_client_super_admin') &&
    limitedWithoutNotes.length === 0 &&
    deniedWithDocs.length === 0 &&
    totalDocuments > 0;

  const checks: BackupVerificationCheck[] = [
    {
      number: 1,
      id: 'full_backup_present',
      title: 'Ketersediaan & Keterbacaan Full Backup JSON',
      status: totalDocuments > 0 && allRecordsReadable ? 'PASS' : 'FAIL',
      evidence: `Ukuran ${(fileSizeBytes / 1024).toFixed(1)} KB · ${totalDocuments} dokumen di ${details.length} jalur.`,
    },
    {
      number: 2,
      id: 'manifest_sha256_present',
      title: 'Ketersediaan Manifest SHA-256',
      status:
        bundleSha256Expected && standaloneManifestMatch !== false
          ? 'PASS'
          : 'FAIL',
      evidence: standaloneManifestText
        ? `Bundle SHA-256: ${bundleSha256Expected.slice(0, 16)}... · Manifest terpisah ${standaloneManifestMatch ? 'COCOK' : 'TIDAK COCOK'}.`
        : bundleSha256Expected
        ? `Manifest tertanam dalam bundle (Bundle SHA-256: ${bundleSha256Expected.slice(0, 16)}...).`
        : 'Manifest SHA-256 tidak ditemukan.',
    },
    {
      number: 3,
      id: 'sha256_checksum_match',
      title: 'Verifikasi Ulang Checksum SHA-256 Full Backup JSON',
      status: bundleSha256Match ? 'PASS' : 'FAIL',
      evidence: bundleSha256Match
        ? `${details.length}/${details.length} koleksi & bundleSha256 cocok 100% (${bundleSha256Computed.slice(0, 16)}...).`
        : `Mismatch terdeteksi! Expected ${bundleSha256Expected.slice(0, 16)}... vs Computed ${bundleSha256Computed.slice(0, 16)}...`,
    },
    {
      number: 4,
      id: 'counts_summary',
      title: 'Jumlah Koleksi, Subcollection, & Dokumen',
      status: totalDocuments > 0 ? 'PASS' : 'WARNING',
      evidence: `${details.length} jalur direncanakan (${succeeded.length} berisi data, ${empty.length} kosong, ${getOnlyOrPartial.length} get-only/parsial) · Top-level ${totalTopLevelDocs} dok · Subcollection ${totalSubcollectionDocs} dok · Total ${totalDocuments} dok.`,
    },
    {
      number: 5,
      id: 'access_matrix',
      title: 'Klasifikasi Koleksi Berhasil / Kosong / Get-Only / Ditolak',
      status: permissionDeniedOrFailed.length === 0 ? (getOnlyOrPartial.length > 0 ? 'WARNING' : 'PASS') : 'FAIL',
      evidence: `Berhasil penuh: ${succeeded.length} · Kosong: ${empty.length} · Hanya allow get / parsial: ${getOnlyOrPartial.length} · Ditolak/Error: ${permissionDeniedOrFailed.length}.`,
    },
    {
      number: 6,
      id: 'no_duplicates',
      title: 'Pencegahan Duplikasi Checkpoint',
      status: totalDuplicates === 0 ? 'PASS' : 'FAIL',
      evidence:
        totalDuplicates === 0
          ? '0 dokumen duplikat terdeteksi pada seluruh koleksi dan subcollection.'
          : `Terdeteksi ${totalDuplicates} duplikasi _path/_docId.`,
    },
    {
      number: 7,
      id: 'users_and_private_coverage',
      title: 'Cakupan Dokumen users & Subcollection users/{uid}/private/info',
      status:
        usersArr.length === 0
          ? 'FAIL'
          : usersMissingPriv === 0
          ? 'PASS'
          : 'WARNING',
      evidence: `${usersWithPriv}/${usersArr.length} pengguna memiliki users/{uid}/private/info (${usersMissingPriv} tidak memiliki / tidak dapat dibaca). Catatan Auth: auth.listUsers() tidak tersedia pada Opsi 2B Zero-IAM.`,
    },
    {
      number: 8,
      id: 'zero_fabrication',
      title: 'Bebas Data Rekonstruksi / Buatan Tanpa Sumber',
      status: zeroFabricationOk ? 'PASS' : 'FAIL',
      evidence: zeroFabricationOk
        ? 'Seluruh dokumen berasal langsung dari read-only Firestore SDK; jalur terbatas memiliki catatan sumber & batasan eksplisit.'
        : 'Ditemukan anomali atau kurangnya catatan batasan pada jalur akses terbatas.',
    },
    {
      number: 9,
      id: 'readable_no_error',
      title: 'File Backup Dapat Dibaca Kembali Tanpa Error',
      status: allRecordsReadable && !bundleParseError && !standaloneParseError ? 'PASS' : 'FAIL',
      evidence: allRecordsReadable
        ? 'Seluruh struktur JSON, _docId, _path, dan payload data tervalidasi tanpa error.'
        : 'Ditemukan record yang rusak atau tidak dapat diparsing.',
    },
    {
      number: 10,
      id: 'read_only_boundary',
      title: 'Jaminan Tidak Mengubah Firestore, Auth, Neon, Prisma, atau Production',
      status: manifest.readOnlyVerified === true ? 'PASS' : 'WARNING',
      evidence: 'Verifikasi berjalan sepenuhnya read-only terhadap file JSON backup tanpa operasi tulis ke sumber maupun target.',
    },
  ];

  const passCount = checks.filter((c) => c.status === 'PASS').length;
  const warningCount = checks.filter((c) => c.status === 'WARNING').length;
  const failCount = checks.filter((c) => c.status === 'FAIL').length;

  return {
    verifiedAt: nowIso,
    sourceType: 'local_upload',
    readOnly: true,
    sessionId: String(manifest.sessionId || 'unknown'),
    overallStatus: failCount > 0 ? 'FAIL' : warningCount > 0 ? 'WARNING' : 'PASS',
    fileSizeBytes,
    bundleSha256Expected,
    bundleSha256Computed,
    bundleSha256Match,
    standaloneManifestMatch,
    summary: {
      passCount,
      warningCount,
      failCount,
      plannedPaths: details.length,
      exportedPaths: succeeded.length,
      emptyPaths: empty.length,
      limitedGetOnlyPaths: getOnlyOrPartial.filter((d) => d.status === 'targeted_get_only').length,
      partialGetOnlyPaths: getOnlyOrPartial.filter((d) => d.status === 'partial_get_only').length,
      permissionDeniedPaths: permissionDeniedOrFailed.filter((d) => d.status === 'permission_denied').length,
      errorPaths: permissionDeniedOrFailed.filter((d) => d.status === 'error').length,
      totalDocuments,
      totalTopLevelDocs,
      totalSubcollectionDocs,
      totalDuplicates,
      usersCount: usersArr.length,
      usersPrivateInfoCount: usersWithPriv,
      usersMissingPrivateInfoCount: usersMissingPriv,
    },
    categories: {
      succeeded,
      empty,
      getOnlyOrPartial,
      permissionDeniedOrFailed,
    },
    collections: details,
    checks,
    integrity: {
      financialTotals: (manifest.integrity?.financialTotals as any) || null,
      collectionsWithoutAllowList: manifest.integrity?.collectionsWithoutAllowList || [],
      firebaseAuthLimitation: manifest.integrity?.firebaseAuthLimitation || null,
    },
  };
}

function buildFatalParseReport(
  verifiedAt: string,
  fileSizeBytes: number,
  reason: string,
  standaloneErr: string
): FirestoreBackupVerificationReport {
  const checks: BackupVerificationCheck[] = [
    {
      number: 1,
      id: 'full_backup_present',
      title: 'Ketersediaan & Keterbacaan Full Backup JSON',
      status: 'FAIL',
      evidence: reason,
    },
    {
      number: 2,
      id: 'manifest_sha256_present',
      title: 'Ketersediaan Manifest SHA-256',
      status: 'FAIL',
      evidence: standaloneErr || 'Manifest SHA-256 tidak ditemukan pada file ini.',
    },
    {
      number: 3,
      id: 'sha256_checksum_match',
      title: 'Verifikasi Ulang Checksum SHA-256 Full Backup JSON',
      status: 'FAIL',
      evidence: 'Tidak dapat memverifikasi checksum karena Full Backup JSON tidak valid atau kosong.',
    },
    {
      number: 4,
      id: 'counts_summary',
      title: 'Jumlah Koleksi, Subcollection, & Dokumen',
      status: 'FAIL',
      evidence: '0 koleksi dan 0 dokumen terbaca.',
    },
    {
      number: 5,
      id: 'access_matrix',
      title: 'Klasifikasi Koleksi Berhasil / Kosong / Get-Only / Ditolak',
      status: 'FAIL',
      evidence: 'Belum ada ekspor Opsi 2B yang dapat diklasifikasi.',
    },
    {
      number: 6,
      id: 'no_duplicates',
      title: 'Pencegahan Duplikasi Checkpoint',
      status: 'WARNING',
      evidence: 'Belum dapat dinilai sebelum file ekspor tersedia.',
    },
    {
      number: 7,
      id: 'users_and_private_coverage',
      title: 'Cakupan Dokumen users & Subcollection users/{uid}/private/info',
      status: 'FAIL',
      evidence: '0 dokumen users dan 0 dokumen users/{uid}/private/info.',
    },
    {
      number: 8,
      id: 'zero_fabrication',
      title: 'Bebas Data Rekonstruksi / Buatan Tanpa Sumber',
      status: 'PASS',
      evidence: 'Sistem tidak merekonstruksi atau mengarang data yang belum diekspor.',
    },
    {
      number: 9,
      id: 'readable_no_error',
      title: 'File Backup Dapat Dibaca Kembali Tanpa Error',
      status: 'FAIL',
      evidence: reason,
    },
    {
      number: 10,
      id: 'read_only_boundary',
      title: 'Jaminan Tidak Mengubah Firestore, Auth, Neon, Prisma, atau Production',
      status: 'PASS',
      evidence: 'Seluruh pemeriksaan bersifat read-only.',
    },
  ];

  return {
    verifiedAt,
    sourceType: 'local_upload',
    readOnly: true,
    sessionId: 'none',
    overallStatus: 'FAIL',
    fileSizeBytes,
    bundleSha256Expected: '',
    bundleSha256Computed: '',
    bundleSha256Match: false,
    standaloneManifestMatch: null,
    summary: {
      passCount: checks.filter((c) => c.status === 'PASS').length,
      warningCount: checks.filter((c) => c.status === 'WARNING').length,
      failCount: checks.filter((c) => c.status === 'FAIL').length,
      plannedPaths: FIRESTORE_COLLECTION_PLAN.length,
      exportedPaths: 0,
      emptyPaths: 0,
      limitedGetOnlyPaths: 0,
      partialGetOnlyPaths: 0,
      permissionDeniedPaths: 0,
      errorPaths: 0,
      totalDocuments: 0,
      totalTopLevelDocs: 0,
      totalSubcollectionDocs: 0,
      totalDuplicates: 0,
      usersCount: 0,
      usersPrivateInfoCount: 0,
      usersMissingPrivateInfoCount: 0,
    },
    categories: {
      succeeded: [],
      empty: [],
      getOnlyOrPartial: [],
      permissionDeniedOrFailed: [],
    },
    collections: [],
    checks,
    integrity: {
      financialTotals: null,
      collectionsWithoutAllowList: [],
      firebaseAuthLimitation: null,
    },
  };
}

export function buildVerificationMarkdownReport(report: FirestoreBackupVerificationReport): string {
  const lines = [
    `# Laporan Verifikasi Backup Firestore (${report.sourceType === 'server_vault' ? 'Vault Server' : 'Upload JSON Lokal'})`,
    '',
    `- **Waktu Verifikasi**: ${new Date(report.verifiedAt).toLocaleString('id-ID')}`,
    `- **Session ID**: \`${report.sessionId}\``,
    `- **Status Keseluruhan**: **${report.overallStatus}** (${report.summary.passCount} PASS · ${report.summary.warningCount} WARNING · ${report.summary.failCount} FAIL)`,
    `- **Bundle SHA-256 Match**: ${report.bundleSha256Match ? 'COCOK' : 'TIDAK COCOK'} (\`${report.bundleSha256Computed}\`)`,
    '',
    '## 10 Poin Verifikasi Backup',
    '| # | Kriteria | Status | Bukti |',
    '|---|---|---|---|',
    ...report.checks.map((c) => `| ${c.number} | ${c.title} | **${c.status}** | ${c.evidence.replace(/\|/g, '/')} |`),
  ];
  return lines.join('\n');
}
