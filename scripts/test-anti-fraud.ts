import assert from 'node:assert/strict';
import http from 'node:http';
import express, { type Request } from 'express';
import {
  clearAntiFraudEngineCachesForTest,
  ensureAntiFraudStoreState,
  evaluateTrafficRisk,
  hasInjectionPayload,
  hashPseudonym,
  pruneExpiredAntiFraudStoreRecords,
  signPayloadHmac,
  verifyPayloadHmac,
} from '../server/antiFraudEngine.ts';
import { attachAdNetworkExtension } from '../server/adNetworkExtension.ts';
import { attachAntiFraudExtension } from '../server/antiFraudExtension.ts';

function createMockPgDb() {
  return {
    query: async () => ({ rows: [], rowCount: 0 }),
    withTransaction: async (fn: any) => fn({ query: async () => ({ rows: [], rowCount: 0 }) }),
    mapUserRow: (r: any) => r,
    mapCampaignRow: (r: any) => r,
    mapAdUnitRow: (r: any) => r,
    mapWebsiteRow: (r: any) => r,
    mapLedgerRow: (r: any) => r,
    pgUpsertAdUnit: async () => {},
    pgUpsertCampaign: async () => {},
    pgUpsertUser: async () => {},
    pgInsertLedger: async (entry: any) => entry || {},
    pgInsertAuditLog: async () => {},
    pgUpsertNotification: async () => {},
    pgGetKv: async () => null,
    pgUpsertKv: async () => {},
    pgLogAdServerDecision: async () => {},
    pgGetCampaignTodaySpendMap: async () => new Map<string, number>(),
    pgGetAdvertiserDeliveryBreakdown: async () => ({ websites: [], recentEvents: [] }),
    pgGetPublisherDeliveryBreakdown: async () => ({ slots: [] }),
    txProcessAdExchangeSettlement: async () => ({ ledgerEntries: [] }),
    txProcessMonetizedGateSpend: async () => ({}),
  };
}

async function runTests() {
  delete process.env.DATABASE_URL;
  delete process.env.DATABASE_URL_PREVIEW;
  clearAntiFraudEngineCachesForTest();

  const now = new Date().toISOString();
  const platformStore: Record<string, any> = {
    users: {
      admin_1: {
        uid: 'admin_1',
        username: 'admin_main',
        email: 'admin@shortlinku.test',
        role: 'super_admin',
        status: 'active',
        availableBalance: 0,
        escrowBalance: 0,
        advertiserBalance: 0,
      },
      pub_1: {
        uid: 'pub_1',
        username: 'publisher_one',
        email: 'pub1@shortlinku.test',
        role: 'publisher',
        status: 'active',
        availableBalance: 10,
        escrowBalance: 0,
        totalEarnings: 10,
        advertiserBalance: 0,
      },
      pub_2: {
        uid: 'pub_2',
        username: 'publisher_two',
        email: 'pub2@shortlinku.test',
        role: 'publisher',
        status: 'active',
        availableBalance: 5,
        escrowBalance: 0,
        totalEarnings: 5,
        advertiserBalance: 0,
      },
      adv_1: {
        uid: 'adv_1',
        username: 'advertiser_one',
        email: 'adv1@shortlinku.test',
        role: 'advertiser',
        status: 'active',
        availableBalance: 0,
        escrowBalance: 0,
        advertiserBalance: 100,
      },
    },
    websites: {
      site_1: {
        id: 'site_1',
        userId: 'pub_1',
        name: 'Tech Blog',
        domain: 'publisher-blog.example',
        url: 'https://publisher-blog.example',
        category: 'Technology',
        verificationStatus: 'verified',
      },
    },
    publisherAdUnits: {
      unit_1: {
        id: 'unit_1',
        userId: 'pub_1',
        websiteId: 'site_1',
        websiteName: 'Tech Blog',
        websiteDomain: 'publisher-blog.example',
        name: 'Header Banner',
        format: 'display_banner',
        size: '300x250',
        category: 'Technology',
        status: 'active',
        approvalStatus: 'approved',
        impressions: 0,
        validImpressions: 0,
        invalidImpressions: 0,
        clicks: 0,
        invalidClicks: 0,
        earningsUsd: 0,
      },
    },
    campaigns: {
      cmp_cpm: {
        id: 'cmp_cpm',
        advertiserId: 'adv_1',
        name: 'CPM Campaign',
        adType: 'banner',
        bannerSize: '300x250',
        title: 'Promo Cloud',
        description: 'Solusi Cloud Hemat',
        callToAction: 'Coba Sekarang',
        destinationUrl: 'https://advertiser-dest.example/offer',
        pricingModel: 'cpm',
        bidRate: 5.0,
        dailyBudget: 50,
        totalBudget: 200,
        spentBudget: 0,
        impressions: 0,
        validClicks: 0,
        invalidImpressions: 0,
        invalidClicks: 0,
        status: 'active',
      },
      cmp_cpc: {
        id: 'cmp_cpc',
        advertiserId: 'adv_1',
        name: 'CPC Campaign',
        adType: 'banner',
        bannerSize: '300x250',
        title: 'Promo SaaS',
        description: 'Analitik Real-Time',
        callToAction: 'Pelajari',
        destinationUrl: 'https://advertiser-dest.example/saas',
        pricingModel: 'cpc',
        bidRate: 0.2,
        dailyBudget: 50,
        totalBudget: 200,
        spentBudget: 0,
        impressions: 0,
        validClicks: 0,
        invalidImpressions: 0,
        invalidClicks: 0,
        status: 'active',
      },
    },
    settings: {
      publisherRevenueSharePct: 70,
      fallbackAdEnabled: true,
      fallbackAdTitle: 'Shortlinku Safe Fallback',
      fallbackAdDescription: 'Iklan aman non-tagihan',
      fallbackAdUrl: 'https://shortlinku.example',
    },
    shortLinks: {},
    directLinks: {},
    clicks: {},
    walletTransactions: [],
    fraudAlerts: [],
    trafficAppeals: [],
    notifications: {},
    auditLogs: {},
    blacklistedIps: {},
    createdAt: now,
  };
  ensureAntiFraudStoreState(platformStore);

  const app = express();
  app.use(express.json());
  const httpServer = http.createServer(app);
  const pgDb = createMockPgDb();

  const verifyFirebaseTokenDetails = async (token: string) => {
    if (token === 'token_pub_1') return { uid: 'pub_1', email: 'pub1@shortlinku.test', emailVerified: true };
    if (token === 'token_pub_2') return { uid: 'pub_2', email: 'pub2@shortlinku.test', emailVerified: true };
    if (token === 'token_adv_1') return { uid: 'adv_1', email: 'adv1@shortlinku.test', emailVerified: true };
    if (token === 'token_admin') return { uid: 'admin_1', email: 'admin@shortlinku.test', emailVerified: true };
    return null;
  };

  const resolveAdminActor = async (req: Request) => {
    if (req.headers['x-test-admin'] === '1') {
      return {
        authorized: true,
        actorRole: 'super_admin' as const,
        isSuperAdmin: true,
        uid: 'admin_1',
        email: 'admin@shortlinku.test',
        username: 'admin_main',
      };
    }
    return null;
  };

  const analyzeVisitor = (req: Request, _id: string, overrideRef?: unknown) => ({
    ipHash: hashPseudonym(String(req.headers['x-forwarded-for'] || '198.51.100.10'), 'ip'),
    country: 'ID',
    device: 'desktop',
    browser: 'Chrome',
    os: 'Windows',
    referrer: String(overrideRef || req.headers.referer || 'https://publisher-blog.example/post'),
    isValid: true,
    isBot: false,
    fraudReason: '',
  });

  const adNetExt = attachAdNetworkExtension({
    app,
    httpServer,
    platformStore,
    scheduleSaveStore: () => {},
    saveStoreNow: () => {},
    pgDb,
    verifyFirebaseTokenDetails,
    verifyAdminToken: () => null,
    resolveAdminActor,
    analyzeVisitor,
    detectCountry: () => 'ID',
    getClientIp: (req) => String(req.headers['x-forwarded-for'] || '198.51.100.10'),
    getLivePlatformSettings: async () => platformStore.settings,
    computeEarnedAmount: async () => ({ cpmRate: 1, earnedAmount: 0.001 }),
    v1Auth: (_req, _res, next) => next(),
    isUrlSafe: () => ({ safe: true }),
    isOutboundUrlSafe: async () => ({ safe: true }),
    adminTokenSecret: 'test_hmac_secret_for_anti_fraud_suite',
    generateSlug: () => 'testslug',
  });

  attachAntiFraudExtension({
    app,
    platformStore,
    scheduleSaveStore: () => {},
    saveStoreNow: () => {},
    pgDb,
    verifyFirebaseTokenDetails,
    resolveAdminActor,
    broadcastRealtime: adNetExt.broadcastRealtime,
  });

  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const addr = httpServer.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    let passed = 0;
    const check = (name: string, fn: () => void | Promise<void>) =>
      Promise.resolve(fn()).then(() => {
        passed += 1;
        console.log(`PASS [${passed}] ${name}`);
      });

    // 1. Clean valid traffic -> score 0..29, immediate serve + valid impression
    await check('1. Clean valid ad serve & impression bills correctly', async () => {
      const serveResp = await fetch(
        `${baseUrl}/api/ad-unit/serve/unit_1?siteOrigin=https://publisher-blog.example&sid=sess_clean_1&jsOk=1&ck=1&sw=1440&sh=900&wd=0`,
        {
          headers: {
            'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
            'x-forwarded-for': '203.0.113.11',
            referer: 'https://publisher-blog.example/post',
          },
        }
      );
      const serveJson: any = await serveResp.json();
      assert.equal(serveResp.status, 200);
      assert.equal(serveJson.filled, true);
      assert.equal(Boolean(serveJson.nonBillable), false);
      assert.ok(serveJson.impressionToken && serveJson.impressionToken !== 'fallback_non_billable');

      const impResp = await fetch(`${baseUrl}/api/ad-unit/impression`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
          'x-forwarded-for': '203.0.113.11',
          origin: 'https://publisher-blog.example',
        },
        body: JSON.stringify({
          unitId: 'unit_1',
          campaignId: serveJson.ad.id,
          token: serveJson.impressionToken,
          viewMs: 1400,
          viewportVisible: true,
          visibilityState: 'visible',
          jsChallengeOk: true,
          cookiesEnabled: true,
          sessionId: 'sess_clean_1',
          siteOrigin: 'https://publisher-blog.example',
        }),
      });
      const impJson: any = await impResp.json();
      assert.equal(impJson.valid, true);
      assert.ok(impJson.riskScore < 30);
    });

    // 2. Headless/WebDriver bot -> serves safe non-billable fallback ad
    await check('2. Headless WebDriver bot serves safe non-billable fallback ad', async () => {
      const resp = await fetch(
        `${baseUrl}/api/ad-unit/serve/unit_1?siteOrigin=https://publisher-blog.example&sid=sess_bot_1&wd=1&jsOk=0&sw=0&sh=0`,
        {
          headers: {
            'user-agent': 'HeadlessChrome/120.0.0.0 Playwright/1.44',
            'x-forwarded-for': '203.0.113.22',
          },
        }
      );
      const json: any = await resp.json();
      assert.equal(json.filled, true);
      assert.equal(json.nonBillable, true);
      assert.equal(json.impressionToken, 'fallback_non_billable');
      assert.equal(json.clickToken, 'fallback_non_billable');
      assert.ok(json.riskScore >= 70);
    });

    // 3. Fake impression (<950ms / hidden) -> unbilled ($0)
    await check('3. Fake non-viewable impression (<950ms, hidden) is unbilled', async () => {
      const advBalBefore = platformStore.users.adv_1.advertiserBalance;
      const pubBalBefore = platformStore.users.pub_1.availableBalance;
      const serveResp = await fetch(
        `${baseUrl}/api/ad-unit/serve/unit_1?siteOrigin=https://publisher-blog.example&sid=sess_fake_imp&jsOk=1&ck=1&sw=1280&sh=800&wd=0`,
        {
          headers: {
            'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126.0.0.0 Safari/537.36',
            'x-forwarded-for': '203.0.113.33',
          },
        }
      );
      const serveJson: any = await serveResp.json();
      const impResp = await fetch(`${baseUrl}/api/ad-unit/impression`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126.0.0.0 Safari/537.36',
          'x-forwarded-for': '203.0.113.33',
          origin: 'https://publisher-blog.example',
        },
        body: JSON.stringify({
          unitId: 'unit_1',
          campaignId: serveJson.ad.id,
          token: serveJson.impressionToken,
          viewMs: 120,
          viewportVisible: false,
          visibilityState: 'hidden',
          sessionId: 'sess_fake_imp',
          siteOrigin: 'https://publisher-blog.example',
        }),
      });
      const impJson: any = await impResp.json();
      assert.equal(impJson.valid, false);
      assert.equal(platformStore.users.adv_1.advertiserBalance, advBalBefore);
      assert.equal(platformStore.users.pub_1.availableBalance, pubBalBefore);
    });

    // 4. Click injection / forged token -> rejected ($0)
    await check('4. Click injection / forged token rejected with $0 charge', async () => {
      const advBalBefore = platformStore.users.adv_1.advertiserBalance;
      const resp = await fetch(`${baseUrl}/api/ad-unit/click`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'Mozilla/5.0 Chrome/126.0.0.0',
          'x-forwarded-for': '203.0.113.44',
        },
        body: JSON.stringify({
          unitId: 'unit_1',
          campaignId: 'cmp_cpc',
          token: 'forged_or_missing_signature.invalid',
          clickDelayMs: 40,
        }),
      });
      const json: any = await resp.json();
      assert.equal(json.valid, false);
      assert.equal(platformStore.users.adv_1.advertiserBalance, advBalBefore);
    });

    // 5. Click flooding burst
    await check('5. Click flooding burst triggers click_flooding signal', () => {
      let lastEval: any = null;
      for (let i = 0; i < 8; i++) {
        lastEval = evaluateTrafficRisk(
          {
            eventScope: 'ad_click',
            trafficSource: 'ad_unit',
            publisherId: 'pub_1',
            adUnitId: 'unit_flood',
            campaignId: 'cmp_cpc',
            ip: '203.0.113.55',
            sessionId: 'sess_flood_1',
            userAgent: 'Mozilla/5.0 Chrome/126.0',
            signatureValid: true,
            clickDelayMs: 800,
          },
          platformStore
        );
      }
      assert.ok(lastEval.detectionReasons.includes('click_flooding'));
    });

    // 6. Repeated artificial visits
    await check('6. Repeated artificial visits detected on same IP + unit', () => {
      let lastEval: any = null;
      for (let i = 0; i < 6; i++) {
        lastEval = evaluateTrafficRisk(
          {
            eventScope: 'ad_serve',
            trafficSource: 'ad_unit',
            publisherId: 'pub_1',
            adUnitId: 'unit_repeat',
            ip: '203.0.113.66',
            sessionId: 'sess_repeat_1',
            userAgent: 'Mozilla/5.0 Chrome/126.0',
            signatureValid: true,
          },
          platformStore
        );
      }
      assert.ok(lastEval.detectionReasons.includes('repeated_artificial_visits'));
    });

    // 7. Traffic exchange manipulation
    await check('7. Traffic exchange referrer (hitleap.com) flagged', () => {
      const res = evaluateTrafficRisk(
        {
          eventScope: 'short_link',
          trafficSource: 'short_link',
          publisherId: 'pub_1',
          linkId: 'lnk_1',
          ip: '203.0.113.77',
          userAgent: 'Mozilla/5.0 Chrome/126.0',
          referrer: 'https://hitleap.com/exchange',
          signatureValid: true,
        },
        platformStore
      );
      assert.ok(res.detectionReasons.includes('traffic_exchange_manipulation'));
      assert.ok(res.riskScore >= 30);
    });

    // 8. Legitimate VPN / proxy solo signal -> capped <= 28 & NOT blocked
    await check('8. Legitimate VPN/proxy solo signal stays <= 28 and is valid (no false positive)', () => {
      const res = evaluateTrafficRisk(
        {
          eventScope: 'ad_serve',
          trafficSource: 'ad_unit',
          publisherId: 'pub_1',
          adUnitId: 'unit_1',
          ip: '203.0.113.88',
          userAgent: 'Mozilla/5.0 Chrome/126.0',
          vpnOrProxyHint: true,
          signatureValid: true,
        },
        platformStore
      );
      assert.equal(res.vpnOrProxyFlag, true);
      assert.ok(res.riskScore <= 28, `Expected <=28, got ${res.riskScore}`);
      assert.equal(res.isValid, true);
      assert.equal(res.shouldServeFallback, false);
    });

    // 9. Datacenter solo vs corroborated with headless/bot
    await check('9. Datacenter IP solo <= 28, corroborated with headless >= 70', () => {
      const solo = evaluateTrafficRisk(
        {
          eventScope: 'ad_serve',
          trafficSource: 'ad_unit',
          publisherId: 'pub_1',
          adUnitId: 'unit_1',
          ip: '203.0.113.99',
          userAgent: 'Mozilla/5.0 Chrome/126.0',
          datacenterHint: true,
          signatureValid: true,
        },
        platformStore
      );
      assert.ok(solo.riskScore <= 28);
      assert.equal(solo.isValid, true);

      const corroborated = evaluateTrafficRisk(
        {
          eventScope: 'ad_serve',
          trafficSource: 'ad_unit',
          publisherId: 'pub_1',
          adUnitId: 'unit_1',
          ip: '203.0.113.100',
          userAgent: 'Mozilla/5.0 Chrome/126.0',
          datacenterHint: true,
          webdriverDetected: true,
          jsChallengeOk: false,
          signatureValid: true,
        },
        platformStore
      );
      assert.ok(corroborated.riskScore >= 70);
      assert.equal(corroborated.isHighRisk, true);
      assert.equal(corroborated.shouldServeFallback, true);
    });

    // 10. Referrer / domain spoofing
    await check('10. Referrer / origin domain mismatch triggers referrer_spoofing', () => {
      const res = evaluateTrafficRisk(
        {
          eventScope: 'ad_serve',
          trafficSource: 'ad_unit',
          publisherId: 'pub_1',
          adUnitId: 'unit_1',
          ip: '203.0.113.101',
          userAgent: 'Mozilla/5.0 Chrome/126.0',
          siteOrigin: 'https://evil-spoof.example',
          registeredDomain: 'publisher-blog.example',
          signatureValid: true,
        },
        platformStore
      );
      assert.ok(res.detectionReasons.includes('referrer_spoofing'));
    });

    // 11. Session manipulation / rotation
    await check('11. Session rotation churn triggers session_manipulation', () => {
      let res: any = null;
      for (let i = 0; i < 6; i++) {
        res = evaluateTrafficRisk(
          {
            eventScope: 'ad_serve',
            trafficSource: 'ad_unit',
            publisherId: 'pub_1',
            adUnitId: 'unit_1',
            ip: '203.0.113.102',
            sessionId: `rot_sess_${i}`,
            userAgent: 'Mozilla/5.0 Chrome/126.0',
            signatureValid: true,
          },
          platformStore
        );
      }
      assert.ok(res.detectionReasons.includes('session_manipulation'));
    });

    // 12. Script injection / XSS payload
    await check('12. Script injection / XSS payload detected & blocked', () => {
      assert.equal(hasInjectionPayload('<script>alert(1)</script>'), true);
      const res = evaluateTrafficRisk(
        {
          eventScope: 'ad_serve',
          trafficSource: 'ad_unit',
          publisherId: 'pub_1',
          adUnitId: 'unit_1',
          ip: '203.0.113.103',
          userAgent: 'Mozilla/5.0 Chrome/126.0',
          referrer: 'https://site.example/?q=<script>alert(1)</script>',
          signatureValid: true,
        },
        platformStore
      );
      assert.ok(res.detectionReasons.includes('script_injection'));
      assert.ok(res.riskScore >= 70);
    });

    // 13. HMAC tamper & Nonce replay
    await check('13. HMAC tamper & nonce replay blocked', () => {
      const signed = signPayloadHmac('test_hmac_secret', { unitId: 'unit_1', exp: Date.now() + 60000 });
      assert.ok(verifyPayloadHmac('test_hmac_secret', signed));
      assert.equal(verifyPayloadHmac('test_hmac_secret', `${signed}tampered`), null);

      const first = evaluateTrafficRisk(
        {
          eventScope: 'ad_click',
          trafficSource: 'ad_unit',
          ip: '203.0.113.104',
          nonce: 'unique_nonce_replay_1',
          userAgent: 'Mozilla/5.0 Chrome/126.0',
          signatureValid: true,
          clickDelayMs: 900,
        },
        platformStore
      );
      assert.equal(first.replayBlocked, false);

      const replay = evaluateTrafficRisk(
        {
          eventScope: 'ad_click',
          trafficSource: 'ad_unit',
          ip: '203.0.113.104',
          nonce: 'unique_nonce_replay_1',
          userAgent: 'Mozilla/5.0 Chrome/126.0',
          signatureValid: true,
          clickDelayMs: 900,
        },
        platformStore
      );
      assert.equal(replay.replayBlocked, true);
      assert.equal(replay.isHighRisk, true);
    });

    // 14. Abnormal spike triggers temporary throttle
    await check('14. Abnormal spike temporarily throttles ad unit & serves fallback', async () => {
      for (let i = 0; i < 47; i++) {
        evaluateTrafficRisk(
          {
            eventScope: 'ad_serve',
            trafficSource: 'ad_unit',
            publisherId: 'pub_1',
            adUnitId: 'unit_spike_test',
            ip: `198.51.100.${(i % 200) + 1}`,
            sessionId: `sp_${i}`,
            userAgent: 'Mozilla/5.0 Chrome/126.0',
            signatureValid: true,
          },
          platformStore
        );
      }
      platformStore.publisherAdUnits.unit_spike_test = {
        ...platformStore.publisherAdUnits.unit_1,
        id: 'unit_spike_test',
        name: 'Spike Unit',
      };
      const serveResp = await fetch(
        `${baseUrl}/api/ad-unit/serve/unit_spike_test?siteOrigin=https://publisher-blog.example&sid=sp_after&jsOk=1&ck=1&sw=1280&sh=800&wd=0`,
        {
          headers: {
            'user-agent': 'Mozilla/5.0 Chrome/126.0.0.0',
            'x-forwarded-for': '203.0.113.150',
          },
        }
      );
      const serveJson: any = await serveResp.json();
      assert.equal(serveJson.nonBillable, true);
      assert.equal(serveJson.throttled, true);
      assert.equal(serveJson.impressionToken, 'fallback_non_billable');
    });

    // 15. Suspicious traffic (30..69) holds earnings in escrow & charges Advertiser $0
    let escrowRevId = '';
    await check('15. Suspicious traffic holds revenue in escrow & charges Advertiser $0', async () => {
      const serveResp = await fetch(
        `${baseUrl}/api/ad-unit/serve/unit_1?siteOrigin=https://publisher-blog.example&sid=sess_escrow_1&jsOk=1&ck=1&sw=1280&sh=800&wd=0`,
        {
          headers: {
            'user-agent': 'Mozilla/5.0 Chrome/126.0.0.0',
            'x-forwarded-for': '203.0.113.160',
          },
        }
      );
      const serveJson: any = await serveResp.json();
      const advBalBefore = platformStore.users.adv_1.advertiserBalance;
      const pubEscrowBefore = platformStore.users.pub_1.escrowBalance;
      const pubAvailBefore = platformStore.users.pub_1.availableBalance;

      const impResp = await fetch(`${baseUrl}/api/ad-unit/impression`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'Mozilla/5.0 Chrome/126.0.0.0',
          'x-forwarded-for': '203.0.113.160',
          origin: 'https://publisher-blog.example',
          referer: 'https://hitleap.com/surf',
        },
        body: JSON.stringify({
          unitId: 'unit_1',
          campaignId: serveJson.ad.id,
          token: serveJson.impressionToken,
          viewMs: 1400,
          viewportVisible: true,
          visibilityState: 'visible',
          jsChallengeOk: true,
          cookiesEnabled: true,
          sessionId: 'sess_escrow_1',
          siteOrigin: 'https://publisher-blog.example',
        }),
      });
      const impJson: any = await impResp.json();
      assert.equal(impJson.escrowHeld, true);
      assert.ok(impJson.riskScore >= 30 && impJson.riskScore < 70);
      assert.equal(platformStore.users.adv_1.advertiserBalance, advBalBefore);
      assert.equal(platformStore.users.pub_1.availableBalance, pubAvailBefore);
      assert.ok(platformStore.users.pub_1.escrowBalance > pubEscrowBefore);
      const rev = platformStore.revenueValidations.find((r: any) => r.status === 'pending_validation');
      assert.ok(rev);
      escrowRevId = rev.id;
    });

    // 16 & 18. Manual review requires reason & releases escrow -> availableBalance
    await check('16. Admin Manual Review rejects missing reason & releases escrow cleanly', async () => {
      const badResp = await fetch(`${baseUrl}/api/admin/anti-fraud/manual-review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({ action: 'release_earnings', revenueValidationId: escrowRevId, reason: 'ok' }),
      });
      assert.equal(badResp.status, 400);

      const pubAvailBefore = platformStore.users.pub_1.availableBalance;
      const pubEscrowBefore = platformStore.users.pub_1.escrowBalance;
      const advBalBefore = platformStore.users.adv_1.advertiserBalance;

      const goodResp = await fetch(`${baseUrl}/api/admin/anti-fraud/manual-review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({
          action: 'release_earnings',
          revenueValidationId: escrowRevId,
          reason: 'Terbukti trafik publisher organik setelah audit log sesi',
        }),
      });
      const goodJson: any = await goodResp.json();
      assert.equal(goodResp.status, 200);
      assert.equal(goodJson.ok, true);
      assert.ok(platformStore.users.pub_1.availableBalance > pubAvailBefore);
      assert.ok(platformStore.users.pub_1.escrowBalance < pubEscrowBefore);
      assert.ok(platformStore.users.adv_1.advertiserBalance < advBalBefore);
      assert.ok(platformStore.fraudAuditLogs.length >= 1);
    });

    // 17. Reverse validated earnings & refund advertiser
    await check('17. Admin Manual Review reverses validated earnings & refunds Advertiser', async () => {
      const advBalBefore = platformStore.users.adv_1.advertiserBalance;
      const pubAvailBefore = platformStore.users.pub_1.availableBalance;

      const revResp = await fetch(`${baseUrl}/api/admin/anti-fraud/manual-review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({
          action: 'reverse_earnings',
          revenueValidationId: escrowRevId,
          reason: 'Penyesuaian pasca-audit ditemukan anomali tambahan',
        }),
      });
      const revJson: any = await revResp.json();
      assert.equal(revResp.status, 200);
      assert.equal(revJson.revenueValidation.status, 'reversed');
      assert.ok(platformStore.users.adv_1.advertiserBalance > advBalBefore);
      assert.ok(platformStore.users.pub_1.availableBalance < pubAvailBefore);
    });

    // 18. Blacklist & CSV Report Export
    await check('18. Admin Blacklist auto-hashes IP & CSV report exports cleanly', async () => {
      const blResp = await fetch(`${baseUrl}/api/admin/anti-fraud/blacklist`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-admin': '1' },
        body: JSON.stringify({
          entryType: 'ip_hash',
          value: '198.51.100.222',
          reason: 'Bot farm IP',
          severity: 'high',
        }),
      });
      const blJson: any = await blResp.json();
      assert.equal(blResp.status, 200);
      assert.notEqual(blJson.item.value, '198.51.100.222');

      const csvResp = await fetch(`${baseUrl}/api/admin/anti-fraud/reports?format=csv`, {
        headers: { 'x-test-admin': '1' },
      });
      assert.equal(csvResp.status, 200);
      const csvText = await csvResp.text();
      assert.ok(csvText.includes('validation_id,created_at'));
    });

    // 19. RBAC & UID Isolation
    await check('19. RBAC denies non-admin & isolates Publisher/Advertiser traffic quality APIs', async () => {
      const denyAdmin = await fetch(`${baseUrl}/api/admin/anti-fraud/overview`, {
        headers: { authorization: 'Bearer token_pub_1' },
      });
      assert.equal(denyAdmin.status, 403);

      const pub1Resp = await fetch(`${baseUrl}/api/publisher/traffic-quality`, {
        headers: { authorization: 'Bearer token_pub_1' },
      });
      const pub1Json: any = await pub1Resp.json();
      assert.equal(pub1Resp.status, 200);
      assert.ok(pub1Json.summary.totalVisitors >= 1);

      const pub2Resp = await fetch(`${baseUrl}/api/publisher/traffic-quality`, {
        headers: { authorization: 'Bearer token_pub_2' },
      });
      const pub2Json: any = await pub2Resp.json();
      assert.equal(pub2Resp.status, 200);
      assert.equal(pub2Json.summary.totalVisitors, 0);

      const advResp = await fetch(`${baseUrl}/api/advertiser/traffic-quality`, {
        headers: { authorization: 'Bearer token_adv_1' },
      });
      const advJson: any = await advResp.json();
      assert.equal(advResp.status, 200);
      assert.ok(advJson.campaigns.length === 2);
    });

    // 20. 90-day retention expiration pruning
    await check('20. 90-day retention pruner removes expired records and keeps active logs', () => {
      const pastIso = new Date(Date.now() - 95 * 86400000).toISOString();
      const futureIso = new Date(Date.now() + 30 * 86400000).toISOString();
      platformStore.trafficValidations.push(
        { id: 'old_log_1', expiresAt: pastIso },
        { id: 'fresh_log_1', expiresAt: futureIso }
      );
      const removed = pruneExpiredAntiFraudStoreRecords(platformStore);
      assert.ok(removed >= 1);
      assert.equal(platformStore.trafficValidations.some((v: any) => v.id === 'old_log_1'), false);
      assert.equal(platformStore.trafficValidations.some((v: any) => v.id === 'fresh_log_1'), true);
    });

    console.log(`\nALL ${passed}/20 ANTI-FRAUD END-TO-END TESTS PASSED.`);
  } finally {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
