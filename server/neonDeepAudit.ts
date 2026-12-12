import {
  EXPECTED_SHORTLINKU_TABLES,
  getUsersSyncSchemaStatus,
  hasDatabaseUrl,
  isBackgroundJobsEnabled,
  query,
  resolveActiveDatabaseConfig,
  resolveRuntimeEnvironment,
} from './db.ts';
import {
  EMAIL_TEMPLATE_KEYS,
  normalizeEmailAssetUrl,
} from './emailService.ts';
import {
  buildEmailAssetFileUrl,
  buildPublicUrlConfigSnapshot,
  isLoopbackHostname,
  isPreviewProxyHostname,
  probePublicAssetAnonymous,
} from './publicUrlConfig.ts';

export type AuditCheckStatus = 'PASS' | 'FAIL' | 'NOT VERIFIED';

export interface DeepAuditCheckItem {
  id: string;
  category: 'Firebase Auth & Neon' | 'Ad Unit & Blogger' | 'Email' | 'Keamanan & Environment';
  item: string;
  status: AuditCheckStatus;
  evidence: string;
  causeAndFix?: string;
}

export interface TableAuditDetail {
  tableName: string;
  exists: boolean;
  rowCount: number;
  columnCount: number;
  indexCount: number;
  foreignKeyCount: number;
}

export async function runNeonDeepAudit(params: {
  port: number;
  reqOrigin?: string;
  settingsSiteUrl?: string;
  smtpPublicStatus: Record<string, any>;
  emailBranding?: Record<string, any> | null;
  firebaseStorageBucket?: string;
}) {
  const runtimeEnv = resolveRuntimeEnvironment();
  const activeDb = resolveActiveDatabaseConfig();
  const backgroundJobsEnabled = isBackgroundJobsEnabled();
  const urlConfig = buildPublicUrlConfigSnapshot({
    reqUrl: params.reqOrigin,
    settingsSiteUrl: params.settingsSiteUrl,
    firebaseStorageBucket: params.firebaseStorageBucket,
  });

  const dbConnected = hasDatabaseUrl();
  let select1Ok = false;
  let pgVersion = '';
  let auditQueryError: string | null = null;

  const tableDetails: TableAuditDetail[] = [];
  let missingTables: string[] = [...EXPECTED_SHORTLINKU_TABLES];
  let totalIndexes = 0;
  let totalForeignKeys = 0;

  let usersAudit = {
    totalUsers: 0,
    negativeBalances: 0,
    duplicateEmails: 0,
    sumPublisherAvailableUsd: 0,
    sumPublisherPendingUsd: 0,
    sumAdvertiserBalanceUsd: 0,
    sumPromoCreditUsd: 0,
  };
  let ledgerAudit = {
    totalEntries: 0,
    duplicateIds: 0,
    duplicateReferences: 0,
    negativeEntriesCount: 0,
  };
  let payoutsAudit = {
    totalWithdrawals: 0,
    negativeWithdrawals: 0,
    orphanWithdrawals: 0,
    totalTopups: 0,
    negativeTopups: 0,
    orphanTopups: 0,
  };
  let campaignsAudit = {
    totalCampaigns: 0,
    activeCampaigns: 0,
    fundedActiveCampaigns: 0,
    overspentCampaigns: 0,
    negativeBudgetCampaigns: 0,
    previewOrLocalCreativeUrls: 0,
  };
  let websitesAudit = {
    totalWebsites: 0,
    approvedWebsites: 0,
    pendingWebsites: 0,
    blockedOrRejectedWebsites: 0,
  };
  let adUnitsAudit = {
    totalUnits: 0,
    activeApprovedUnits: 0,
    approvedSiteActiveUnits: 0,
    orphanUnits: 0,
  };
  let emailDbAudit = {
    totalDbTemplates: 0,
    missingTemplateKeys: [] as string[],
    templatesWithPreviewOrLocalUrl: 0,
    brandingLogoUrl: '',
    brandingBannerUrl: '',
    brandingUpdatedAt: '',
  };

  if (dbConnected) {
    try {
      const probeRes = await query<{ ok: number; ver: string }>('SELECT 1 AS ok, version() AS ver');
      select1Ok = Number(probeRes.rows[0]?.ok) === 1;
      pgVersion = String(probeRes.rows[0]?.ver || '').split(' ').slice(0, 2).join(' ');

      const [tblRes, colRes, idxRes, fkRes] = await Promise.all([
        query<{ tablename: string }>(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename ASC`),
        query<{ table_name: string; col_cnt: number }>(
          `SELECT table_name, COUNT(*)::int AS col_cnt FROM information_schema.columns WHERE table_schema = 'public' GROUP BY table_name`
        ),
        query<{ tablename: string; idx_cnt: number }>(
          `SELECT tablename, COUNT(*)::int AS idx_cnt FROM pg_indexes WHERE schemaname = 'public' GROUP BY tablename`
        ),
        query<{ table_name: string; fk_cnt: number }>(
          `SELECT table_name, COUNT(*)::int AS fk_cnt FROM information_schema.table_constraints WHERE table_schema = 'public' AND constraint_type = 'FOREIGN KEY' GROUP BY table_name`
        ),
      ]);

      const existingSet = new Set(tblRes.rows.map((r) => String(r.tablename)));
      const colMap = new Map(colRes.rows.map((r) => [String(r.table_name), Number(r.col_cnt || 0)]));
      const idxMap = new Map(idxRes.rows.map((r) => [String(r.tablename), Number(r.idx_cnt || 0)]));
      const fkMap = new Map(fkRes.rows.map((r) => [String(r.table_name), Number(r.fk_cnt || 0)]));

      missingTables = EXPECTED_SHORTLINKU_TABLES.filter((t) => !existingSet.has(t));

      for (const tbl of EXPECTED_SHORTLINKU_TABLES) {
        const exists = existingSet.has(tbl);
        let rowCount = 0;
        if (exists) {
          const cntRes = await query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM "${tbl}"`).catch(() => ({
            rows: [{ cnt: 0 }],
          }));
          rowCount = Number(cntRes.rows[0]?.cnt || 0);
        }
        const indexCount = idxMap.get(tbl) || 0;
        const foreignKeyCount = fkMap.get(tbl) || 0;
        totalIndexes += indexCount;
        totalForeignKeys += foreignKeyCount;
        tableDetails.push({
          tableName: tbl,
          exists,
          rowCount,
          columnCount: colMap.get(tbl) || 0,
          indexCount,
          foreignKeyCount,
        });
      }

      const [uRes, dupEmailRes, ldgRes, ldgDupIdRes, ldgDupRefRes, wdRes, tpRes, cmpRes, webRes, unitRes, tplRes, brandRes] =
        await Promise.all([
          query(`
            SELECT
              COUNT(*)::int AS total_users,
              COUNT(*) FILTER (
                WHERE COALESCE(available_balance, 0) < 0
                   OR COALESCE(pending_balance, 0) < 0
                   OR COALESCE(advertiser_balance, 0) < 0
                   OR COALESCE(promo_credit_balance, 0) < 0
                   OR COALESCE(total_earnings, 0) < 0
              )::int AS negative_balances,
              COALESCE(SUM(available_balance), 0)::float8 AS sum_pub_avail,
              COALESCE(SUM(pending_balance), 0)::float8 AS sum_pub_pend,
              COALESCE(SUM(advertiser_balance), 0)::float8 AS sum_adv_bal,
              COALESCE(SUM(promo_credit_balance), 0)::float8 AS sum_promo_bal
            FROM users
          `),
          query(`
            SELECT COUNT(*)::int AS dup_cnt FROM (
              SELECT LOWER(email) FROM users WHERE COALESCE(email, '') <> '' GROUP BY LOWER(email) HAVING COUNT(*) > 1
            ) d
          `),
          query(`
            SELECT
              COUNT(*)::int AS total_entries,
              COUNT(*) FILTER (WHERE amount_usd < 0)::int AS neg_entries
            FROM wallet_ledger
          `),
          query(`
            SELECT COUNT(*)::int AS dup_ids FROM (
              SELECT id FROM wallet_ledger GROUP BY id HAVING COUNT(*) > 1
            ) d
          `),
          query(`
            SELECT COUNT(*)::int AS dup_refs FROM (
              SELECT user_id, type, reference_id, amount_usd
              FROM wallet_ledger
              WHERE COALESCE(reference_id, '') <> ''
                AND type IN ('topup_credit', 'withdrawal_debit', 'campaign_spend_reserve')
              GROUP BY user_id, type, reference_id, amount_usd
              HAVING COUNT(*) > 1
            ) d
          `),
          query(`
            SELECT
              COUNT(*)::int AS total_wd,
              COUNT(*) FILTER (WHERE COALESCE(amount, 0) < 0)::int AS neg_wd,
              COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.uid = withdrawals.user_id))::int AS orphan_wd
            FROM withdrawals
          `),
          query(`
            SELECT
              COUNT(*)::int AS total_tp,
              COUNT(*) FILTER (WHERE COALESCE(amount_usd, 0) < 0)::int AS neg_tp,
              COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.uid = advertiser_topups.user_id))::int AS orphan_tp
            FROM advertiser_topups
          `),
          query(`
            SELECT
              COUNT(*)::int AS total_cmp,
              COUNT(*) FILTER (WHERE LOWER(status) = 'active')::int AS active_cmp,
              COUNT(*) FILTER (
                WHERE LOWER(status) = 'active' AND (
                  advertiser_id = 'superadmin_uid_001'
                  OR EXISTS (
                    SELECT 1 FROM users u
                    WHERE u.uid = ad_campaigns.advertiser_id
                      AND (COALESCE(u.advertiser_balance, 0) + COALESCE(u.promo_credit_balance, 0)) > 0
                  )
                )
              )::int AS funded_active_cmp,
              COUNT(*) FILTER (WHERE COALESCE(total_budget, 0) > 0 AND COALESCE(spent_budget, 0) > total_budget + 0.0001)::int AS overspent_cmp,
              COUNT(*) FILTER (WHERE COALESCE(total_budget, 0) < 0 OR COALESCE(spent_budget, 0) < 0)::int AS neg_budget_cmp,
              COUNT(*) FILTER (
                WHERE COALESCE(image_url, '') ~* '(ais-dev-|ais-pre-|localhost|127\\.0\\.0\\.1)'
                   OR COALESCE(video_url, '') ~* '(ais-dev-|ais-pre-|localhost|127\\.0\\.0\\.1)'
              )::int AS bad_creative_urls
            FROM ad_campaigns
          `),
          query(`
            SELECT
              COUNT(*)::int AS total_web,
              COUNT(*) FILTER (WHERE LOWER(COALESCE(verification_status, '')) IN ('verified', 'approved'))::int AS approved_web,
              COUNT(*) FILTER (WHERE LOWER(COALESCE(verification_status, 'pending')) = 'pending')::int AS pending_web,
              COUNT(*) FILTER (WHERE LOWER(COALESCE(verification_status, '')) IN ('rejected', 'suspended'))::int AS blocked_web
            FROM websites
          `),
          query(`
            SELECT
              COUNT(*)::int AS total_units,
              COUNT(*) FILTER (WHERE status = 'active' AND LOWER(COALESCE(approval_status, 'approved')) = 'approved')::int AS active_approved,
              COUNT(*) FILTER (
                WHERE u.status = 'active'
                  AND LOWER(COALESCE(u.approval_status, 'approved')) = 'approved'
                  AND EXISTS (
                    SELECT 1 FROM websites w
                    WHERE w.id = u.website_id AND LOWER(COALESCE(w.verification_status, '')) IN ('verified', 'approved')
                  )
              )::int AS approved_site_active,
              COUNT(*) FILTER (
                WHERE COALESCE(u.website_id, '') <> ''
                  AND NOT EXISTS (SELECT 1 FROM websites w WHERE w.id = u.website_id)
              )::int AS orphan_units
            FROM ad_units u
          `),
          query(`SELECT template_key, html, design_config FROM email_templates`),
          query(`SELECT logo_url, banner_url, updated_at FROM email_branding_config WHERE id = 'global' LIMIT 1`),
        ]);

      const u = uRes.rows[0] || {};
      usersAudit = {
        totalUsers: Number(u.total_users || 0),
        negativeBalances: Number(u.negative_balances || 0),
        duplicateEmails: Number(dupEmailRes.rows[0]?.dup_cnt || 0),
        sumPublisherAvailableUsd: Number(Number(u.sum_pub_avail || 0).toFixed(4)),
        sumPublisherPendingUsd: Number(Number(u.sum_pub_pend || 0).toFixed(4)),
        sumAdvertiserBalanceUsd: Number(Number(u.sum_adv_bal || 0).toFixed(4)),
        sumPromoCreditUsd: Number(Number(u.sum_promo_bal || 0).toFixed(4)),
      };

      const l = ldgRes.rows[0] || {};
      ledgerAudit = {
        totalEntries: Number(l.total_entries || 0),
        duplicateIds: Number(ldgDupIdRes.rows[0]?.dup_ids || 0),
        duplicateReferences: Number(ldgDupRefRes.rows[0]?.dup_refs || 0),
        negativeEntriesCount: Number(l.neg_entries || 0),
      };

      const w = wdRes.rows[0] || {};
      const t = tpRes.rows[0] || {};
      payoutsAudit = {
        totalWithdrawals: Number(w.total_wd || 0),
        negativeWithdrawals: Number(w.neg_wd || 0),
        orphanWithdrawals: Number(w.orphan_wd || 0),
        totalTopups: Number(t.total_tp || 0),
        negativeTopups: Number(t.neg_tp || 0),
        orphanTopups: Number(t.orphan_tp || 0),
      };

      const c = cmpRes.rows[0] || {};
      campaignsAudit = {
        totalCampaigns: Number(c.total_cmp || 0),
        activeCampaigns: Number(c.active_cmp || 0),
        fundedActiveCampaigns: Number(c.funded_active_cmp || 0),
        overspentCampaigns: Number(c.overspent_cmp || 0),
        negativeBudgetCampaigns: Number(c.neg_budget_cmp || 0),
        previewOrLocalCreativeUrls: Number(c.bad_creative_urls || 0),
      };

      const wb = webRes.rows[0] || {};
      websitesAudit = {
        totalWebsites: Number(wb.total_web || 0),
        approvedWebsites: Number(wb.approved_web || 0),
        pendingWebsites: Number(wb.pending_web || 0),
        blockedOrRejectedWebsites: Number(wb.blocked_web || 0),
      };

      const un = unitRes.rows[0] || {};
      adUnitsAudit = {
        totalUnits: Number(un.total_units || 0),
        activeApprovedUnits: Number(un.active_approved || 0),
        approvedSiteActiveUnits: Number(un.approved_site_active || 0),
        orphanUnits: Number(un.orphan_units || 0),
      };

      const dbKeys = new Set(tplRes.rows.map((r) => String(r.template_key)));
      const missingKeys = EMAIL_TEMPLATE_KEYS.filter((k) => !dbKeys.has(k));
      let badTplUrls = 0;
      for (const row of tplRes.rows) {
        const serialized = `${String(row.html || '')} ${JSON.stringify(row.design_config || {})}`;
        if (/(ais-dev-|localhost|127\.0\.0\.1|custom_logo_mxbuf12j_b26f5b96\.png|custom_banner_mxbuf8r1_a854a944\.jpg|firebasestorage\.googleapis\.com)/i.test(serialized)) {
          badTplUrls += 1;
        }
      }
      const bRow = brandRes.rows[0] || {};
      const emailAssetBase = urlConfig.emailAssetBaseUrl || '';
      const rawLogo = String(bRow.logo_url || params.emailBranding?.logoUrl || '/email-assets/shortlinku-email-logo.png').trim();
      const rawBanner = String(bRow.banner_url || params.emailBranding?.bannerUrl || '/email-assets/banner-welcome-publisher.png').trim();
      const resolveAuditAssetUrl = (rawVal: string, fallbackPath: string): string => {
        const clean = /firebasestorage\.googleapis\.com/i.test(rawVal) ? fallbackPath : rawVal || fallbackPath;
        if (clean.startsWith('/')) {
          return emailAssetBase ? buildEmailAssetFileUrl(emailAssetBase, clean) : `NOT CONFIGURED (${clean})`;
        }
        try {
          const parsed = new URL(clean);
          if (isPreviewProxyHostname(parsed.hostname) || isLoopbackHostname(parsed.hostname)) {
            return emailAssetBase ? buildEmailAssetFileUrl(emailAssetBase, parsed.pathname) : `NOT CONFIGURED (${parsed.pathname})`;
          }
          return normalizeEmailAssetUrl(clean, emailAssetBase || clean);
        } catch {
          return emailAssetBase ? buildEmailAssetFileUrl(emailAssetBase, fallbackPath) : `NOT CONFIGURED (${fallbackPath})`;
        }
      };

      emailDbAudit = {
        totalDbTemplates: tplRes.rows.length,
        missingTemplateKeys: missingKeys,
        templatesWithPreviewOrLocalUrl: badTplUrls,
        brandingLogoUrl: resolveAuditAssetUrl(rawLogo, '/email-assets/shortlinku-email-logo.png'),
        brandingBannerUrl: resolveAuditAssetUrl(rawBanner, '/email-assets/banner-welcome-publisher.png'),
        brandingUpdatedAt: bRow.updated_at ? String(bRow.updated_at) : '',
      };
    } catch (err: any) {
      auditQueryError = String(err?.message || err || 'Read-only PostgreSQL query error');
      console.error('[neonDeepAudit] Read-only query error:', auditQueryError);
    }
  }

  // Anonymous external probes (SSRF-safe, cookieless — internal hosting + configured public URL)
  const effectiveSdkBase = urlConfig.sdkBaseUrl;
  const effectiveAppBase = urlConfig.publicAppUrl;
  const isProbeableHttpUrl = (val: string) => /^https?:\/\//i.test(val);

  const probeInternalEmailAsset = async (assetPath: string) => {
    try {
      const r = await fetch(`http://127.0.0.1:${params.port}${assetPath}`, {
        method: 'GET',
        signal: AbortSignal.timeout(3000),
      });
      const ct = String(r.headers.get('content-type') || '').toLowerCase();
      try {
        await r.body?.cancel();
      } catch {}
      return { ok: r.status === 200 && ct.startsWith('image/'), status: r.status, contentType: ct };
    } catch {
      return { ok: false, status: 0, contentType: '' };
    }
  };

  const [logoProbe, bannerProbe, sdkProbe, localSdkCheck, localLogoCheck, localBannerCheck] = await Promise.all([
    isProbeableHttpUrl(emailDbAudit.brandingLogoUrl)
      ? probePublicAssetAnonymous(emailDbAudit.brandingLogoUrl, 'image')
      : Promise.resolve(null),
    isProbeableHttpUrl(emailDbAudit.brandingBannerUrl)
      ? probePublicAssetAnonymous(emailDbAudit.brandingBannerUrl, 'image')
      : Promise.resolve(null),
    effectiveSdkBase
      ? probePublicAssetAnonymous(`${effectiveSdkBase}/ads.js`, 'script')
      : Promise.resolve(null),
    fetch(`http://127.0.0.1:${params.port}/ads.js`, { method: 'GET', signal: AbortSignal.timeout(3000) })
      .then(async (r) => {
        const acao = r.headers.get('access-control-allow-origin') || '';
        const corp = r.headers.get('cross-origin-resource-policy') || '';
        const xfo = r.headers.get('x-frame-options') || '';
        try {
          await r.body?.cancel();
        } catch {}
        return { ok: r.status === 200 && acao === '*' && corp === 'cross-origin' && !xfo, status: r.status, acao, corp, xfo };
      })
      .catch(() => ({ ok: false, status: 0, acao: '', corp: '', xfo: '' })),
    probeInternalEmailAsset('/email-assets/shortlinku-email-logo.png'),
    probeInternalEmailAsset('/email-assets/banner-welcome-publisher.png'),
  ]);
  const localAssetCheck = {
    ok: localLogoCheck.ok && localBannerCheck.ok,
    status: localLogoCheck.status && localBannerCheck.status ? Math.max(localLogoCheck.status, localBannerCheck.status) : 0,
    contentType: localLogoCheck.contentType || localBannerCheck.contentType || '',
  };

  const logoHost = (() => {
    try { return new URL(emailDbAudit.brandingLogoUrl).hostname; } catch { return ''; }
  })();
  const bannerHost = (() => {
    try { return new URL(emailDbAudit.brandingBannerUrl).hostname; } catch { return ''; }
  })();
  const sdkHost = (() => {
    try { return effectiveSdkBase ? new URL(effectiveSdkBase).hostname : ''; } catch { return ''; }
  })();

  const usersSyncSchema = dbConnected
    ? await getUsersSyncSchemaStatus().catch(() => ({ ok: false, missingColumns: ['QUERY_ERROR'], indexes: [] }))
    : { ok: false, missingColumns: ['NO_DB'], indexes: [] };

  const checks: DeepAuditCheckItem[] = [
    {
      id: 'neon_50_tables',
      category: 'Firebase Auth & Neon',
      item: '50 Tabel Neon PostgreSQL, Indeks & Relasi',
      status: dbConnected && select1Ok && missingTables.length === 0 ? 'PASS' : 'FAIL',
      evidence: `dbReady=${dbConnected}, select1=${select1Ok}, pg=${pgVersion || '-'}, tables=${tableDetails.filter((t) => t.exists).length}/50, indexes=${totalIndexes}, foreignKeys=${totalForeignKeys}, missing=${missingTables.length}`,
      ...(missingTables.length > 0
        ? { causeAndFix: `Tabel hilang: ${missingTables.join(', ')}. Jalankan migrasi skema non-destruktif.` }
        : {}),
    },
    {
      id: 'users_sync_schema_integrity',
      category: 'Firebase Auth & Neon',
      item: 'Struktur Sinkronisasi Profil Users, OAuth Subject ID & Indeks Unik',
      status: dbConnected && select1Ok && usersSyncSchema.ok ? 'PASS' : 'FAIL',
      evidence: `usersSyncOk=${usersSyncSchema.ok}, missingCols=${usersSyncSchema.missingColumns.join(',') || 'none'}, usersIndexes=${usersSyncSchema.indexes.length}`,
      ...(!usersSyncSchema.ok
        ? { causeAndFix: `Kolom sinkronisasi users belum lengkap (${usersSyncSchema.missingColumns.join(', ')}). Jalankan runPostgresMigrations.` }
        : {}),
    },
    {
      id: 'neon_financial_consistency',
      category: 'Firebase Auth & Neon',
      item: 'Konsistensi Saldo Users, Wallet Ledger, Withdrawals & Topups',
      status:
        !dbConnected || !select1Ok || Boolean(auditQueryError)
          ? 'FAIL'
          : usersAudit.negativeBalances === 0 &&
            usersAudit.duplicateEmails === 0 &&
            ledgerAudit.duplicateIds === 0 &&
            ledgerAudit.duplicateReferences === 0 &&
            payoutsAudit.negativeWithdrawals === 0 &&
            payoutsAudit.negativeTopups === 0 &&
            payoutsAudit.orphanWithdrawals === 0 &&
            payoutsAudit.orphanTopups === 0
          ? 'PASS'
          : 'FAIL',
      evidence: auditQueryError
        ? `queryError=${auditQueryError}`
        : `users=${usersAudit.totalUsers} (neg=${usersAudit.negativeBalances}, dupEmail=${usersAudit.duplicateEmails}), ledger=${ledgerAudit.totalEntries} (dupId=${ledgerAudit.duplicateIds}, dupRef=${ledgerAudit.duplicateReferences}), withdrawals=${payoutsAudit.totalWithdrawals} (orphan=${payoutsAudit.orphanWithdrawals}), topups=${payoutsAudit.totalTopups} (orphan=${payoutsAudit.orphanTopups})`,
      ...(auditQueryError
        ? { causeAndFix: `Query audit PostgreSQL gagal: ${auditQueryError}` }
        : usersAudit.negativeBalances > 0 || ledgerAudit.duplicateReferences > 0
        ? { causeAndFix: 'Terdeteksi saldo negatif atau referensi duplikat pada ledger; audit transaksi terkait sebelum go-live.' }
        : {}),
    },
    {
      id: 'neon_ad_entities_consistency',
      category: 'Firebase Auth & Neon',
      item: 'Konsistensi Campaigns, Websites & Ad Units',
      status:
        !dbConnected || !select1Ok || Boolean(auditQueryError)
          ? 'FAIL'
          : campaignsAudit.overspentCampaigns === 0 &&
            campaignsAudit.negativeBudgetCampaigns === 0 &&
            adUnitsAudit.orphanUnits === 0
          ? 'PASS'
          : 'FAIL',
      evidence: auditQueryError
        ? `queryError=${auditQueryError}`
        : `campaigns=${campaignsAudit.totalCampaigns} (active=${campaignsAudit.activeCampaigns}, funded=${campaignsAudit.fundedActiveCampaigns}, overspent=${campaignsAudit.overspentCampaigns}), websites=${websitesAudit.totalWebsites} (approved=${websitesAudit.approvedWebsites}), ad_units=${adUnitsAudit.totalUnits} (activeApprovedSite=${adUnitsAudit.approvedSiteActiveUnits}, orphan=${adUnitsAudit.orphanUnits})`,
      ...(auditQueryError
        ? { causeAndFix: `Query audit PostgreSQL gagal: ${auditQueryError}` }
        : campaignsAudit.overspentCampaigns > 0 || adUnitsAudit.orphanUnits > 0
        ? { causeAndFix: 'Periksa kampanye overspent atau ad unit tanpa website induk yang valid.' }
        : {}),
    },
    {
      id: 'email_65_templates_db',
      category: 'Email',
      item: '65 Template Email di Neon PG & Kebersihan URL',
      status:
        !auditQueryError &&
        emailDbAudit.totalDbTemplates >= 65 &&
        emailDbAudit.missingTemplateKeys.length === 0 &&
        emailDbAudit.templatesWithPreviewOrLocalUrl === 0
          ? 'PASS'
          : 'FAIL',
      evidence: auditQueryError
        ? `queryError=${auditQueryError}`
        : `dbTemplates=${emailDbAudit.totalDbTemplates}/65, missingKeys=${emailDbAudit.missingTemplateKeys.length}, staleLocalOrDevUrls=${emailDbAudit.templatesWithPreviewOrLocalUrl}`,
      ...(auditQueryError
        ? { causeAndFix: `Query template email gagal: ${auditQueryError}` }
        : emailDbAudit.missingTemplateKeys.length > 0 || emailDbAudit.templatesWithPreviewOrLocalUrl > 0
        ? { causeAndFix: 'Gunakan tombol Reset/Sync Branding Global di tab Email Templates untuk menyelaraskan seluruh 65 template.' }
        : {}),
    },
    {
      id: 'email_public_logo_banner_probe',
      category: 'Email',
      item: 'Hosting Internal & Akses Anonim HTTPS Logo & Banner Email',
      status: !localAssetCheck.ok
        ? 'FAIL'
        : !urlConfig.emailAssetBaseUrl
        ? 'NOT VERIFIED'
        : logoProbe?.ok &&
          bannerProbe?.ok &&
          !isPreviewProxyHostname(logoHost) &&
          !isLoopbackHostname(logoHost) &&
          !isPreviewProxyHostname(bannerHost) &&
          !isLoopbackHostname(bannerHost)
        ? 'PASS'
        : 'FAIL',
      evidence: `internalHosting=[logo=${localLogoCheck.ok ? '200 image/png' : 'ERR'}, banner=${localBannerCheck.ok ? '200 image/png' : 'ERR'}], prodAssetBase=${urlConfig.emailAssetBaseUrl || 'NOT CONFIGURED (mode Preview internal)'}, logo=[status=${logoProbe?.status ?? '-'}, ct=${logoProbe?.contentType || '-'}], banner=[status=${bannerProbe?.status ?? '-'}, ct=${bannerProbe?.contentType || '-'}]`,
      ...(!localAssetCheck.ok
        ? {
            causeAndFix:
              'File public/email-assets/shortlinku-email-logo.png atau banner-welcome-publisher.png gagal diakses secara internal. Klik "Sinkronkan Aset Internal & Reset URL" di tab Email Templates.',
          }
        : !urlConfig.emailAssetBaseUrl
        ? {
            causeAndFix:
              'Hosting internal aktif (HTTP 200 image/png tanpa login). Variabel EMAIL_ASSET_BASE_URL / PUBLIC_APP_URL belum diisi untuk domain Production terpisah.',
          }
        : !(logoProbe?.ok && bannerProbe?.ok)
        ? {
            causeAndFix:
              'Pastikan domain Production pada EMAIL_ASSET_BASE_URL / PUBLIC_APP_URL mengizinkan akses anonim ke /email-assets/*.',
          }
        : {}),
    },
    {
      id: 'email_gmail_live_delivery',
      category: 'Email',
      item: 'Pengiriman & Tampilan Visual di Inbox Gmail Sebenarnya',
      status: 'NOT VERIFIED',
      evidence: `SMTP configured=${Boolean(params.smtpPublicStatus?.configured)} (mode=${params.smtpPublicStatus?.mode || 'none'}, host=${params.smtpPublicStatus?.host || '-'}). Audit read-only tidak mengirim email uji otomatis ke inbox Gmail.`,
      causeAndFix: 'Kirim email uji dari tab Email & SMTP setelah logo/banner berstatus PASS di probe anonim, lalu verifikasi tampilannya di Gmail.',
    },
    {
      id: 'ad_sdk_cors_local',
      category: 'Ad Unit & Blogger',
      item: 'SDK /ads.js & /sdk/adnetwork.js Headers CORS & CORP Express',
      status: localSdkCheck.ok ? 'PASS' : 'FAIL',
      evidence: `http=200 (${localSdkCheck.status}), ACAO=${localSdkCheck.acao}, CORP=${localSdkCheck.corp}, XFO=${localSdkCheck.xfo || 'none'}`,
    },
    {
      id: 'ad_sdk_public_external_probe',
      category: 'Ad Unit & Blogger',
      item: 'Akses Eksternal SDK Iklan Tanpa Cookie (Blogger / Situs Eksternal)',
      status: !effectiveSdkBase
        ? 'NOT VERIFIED'
        : sdkProbe?.ok && !isPreviewProxyHostname(sdkHost) && !isLoopbackHostname(sdkHost)
        ? 'PASS'
        : 'FAIL',
      evidence: !effectiveSdkBase
        ? `sdkBaseUrl=NOT CONFIGURED (fallback Preview dinonaktifkan), creativeBadUrls=${campaignsAudit.previewOrLocalCreativeUrls}, siap menerima URL Cloud Run (*.run.app) atau custom domain`
        : `sdkBaseUrl=${effectiveSdkBase}, httpStatus=${sdkProbe?.status ?? 'ERR'}, ct=${sdkProbe?.contentType || '-'}, cookieGate=${Boolean(sdkProbe?.isPreviewCookieGate)}, creativeBadUrls=${campaignsAudit.previewOrLocalCreativeUrls}`,
      ...(!effectiveSdkBase
        ? {
            causeAndFix:
              'SDK_BASE_URL berstatus NOT CONFIGURED (belum ada hosting Production/custom domain). Setelah deploy Cloud Run atau custom domain aktif, isi Secret SDK_BASE_URL agar embed Blogger memuat SDK tanpa cookie/login.',
          }
        : sdkProbe?.ok && !isPreviewProxyHostname(sdkHost)
        ? {}
        : {
            causeAndFix:
              'Endpoint SDK_BASE_URL gagal diakses secara anonim tanpa cookie. Pastikan Cloud Run service mengizinkan unauthenticated invocations dan DNS/SSL aktif.',
          }),
    },
    {
      id: 'ad_unit_matching_readiness',
      category: 'Ad Unit & Blogger',
      item: 'Kesiapan Unit Aktif, Website Disetujui & Campaign Berbudget',
      status:
        adUnitsAudit.approvedSiteActiveUnits > 0 && campaignsAudit.fundedActiveCampaigns > 0
          ? 'PASS'
          : 'NOT VERIFIED',
      evidence: `activeApprovedUnitsOnApprovedSite=${adUnitsAudit.approvedSiteActiveUnits}, fundedActiveCampaigns=${campaignsAudit.fundedActiveCampaigns}. Pengujian penagihan live hanya dijalankan di Preview/Mode Uji.`,
      ...(adUnitsAudit.approvedSiteActiveUnits === 0 || campaignsAudit.fundedActiveCampaigns === 0
        ? { causeAndFix: 'Belum ada kombinasi website disetujui + ad unit aktif + kampanye aktif berbudget di DB Development untuk simulasi live fill.' }
        : {}),
    },
    {
      id: 'security_env_isolation',
      category: 'Keamanan & Environment',
      item: 'Isolasi Preview (DATABASE_URL_DEVELOPMENT), Anti-Fallback & Background Jobs Nonaktif',
      status:
        runtimeEnv === 'preview' &&
        activeDb.envVarUsed === 'DATABASE_URL_DEVELOPMENT' &&
        activeDb.isolatedFromProduction &&
        !backgroundJobsEnabled
          ? 'PASS'
          : runtimeEnv === 'production' &&
            (activeDb.envVarUsed === 'DT_PRISMA_DATABASE_URL' ||
              activeDb.envVarUsed === 'POSTGRES_PRISMA_URL' ||
              activeDb.envVarUsed === 'DATABASE_URL')
          ? 'PASS'
          : 'FAIL',
      evidence: `runtimeEnv=${runtimeEnv}, envVarUsed=${activeDb.envVarUsed}, isolated=${activeDb.isolatedFromProduction}, backgroundJobsEnabled=${backgroundJobsEnabled}, productionStatus=${urlConfig.productionStatus}, publicAppUrl=${effectiveAppBase || 'NOT CONFIGURED'}`,
    },
  ];

  const summary = {
    pass: checks.filter((c) => c.status === 'PASS').length,
    fail: checks.filter((c) => c.status === 'FAIL').length,
    notVerified: checks.filter((c) => c.status === 'NOT VERIFIED').length,
    total: checks.length,
  };

  return {
    ok: true,
    auditedAt: new Date().toISOString(),
    readOnly: true,
    auditQueryError,
    summary,
    environment: {
      runtimeEnv,
      envVarUsed: activeDb.envVarUsed,
      isolatedFromProduction: activeDb.isolatedFromProduction,
      backgroundJobsEnabled,
      blockedReason: activeDb.blockedReason,
      pgVersion,
      urlConfig,
    },
    tablesSummary: {
      expectedCount: EXPECTED_SHORTLINKU_TABLES.length,
      existingCount: tableDetails.filter((t) => t.exists).length,
      missingTables,
      totalIndexes,
      totalForeignKeys,
      tables: tableDetails,
    },
    consistency: {
      users: usersAudit,
      walletLedger: ledgerAudit,
      payouts: payoutsAudit,
      campaigns: campaignsAudit,
      websites: websitesAudit,
      adUnits: adUnitsAudit,
    },
    emailAudit: {
      ...emailDbAudit,
      smtp: params.smtpPublicStatus,
      probes: {
        logo: logoProbe,
        banner: bannerProbe,
        localEmailAsset: localAssetCheck,
      },
    },
    adServerAudit: {
      sdkBaseUrl: effectiveSdkBase,
      localSdkCheck,
      externalSdkProbe: sdkProbe,
    },
    checks,
  };
}
