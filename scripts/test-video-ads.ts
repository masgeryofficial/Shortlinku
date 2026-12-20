import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { attachAdNetworkExtension } from '../server/adNetworkExtension.ts';
import { ensureAntiFraudStoreState, hashPseudonym } from '../server/antiFraudEngine.ts';
import { buildUniversalAdEmbedSnippet, buildTestPlacementSnippet } from '../src/lib/adEmbedSnippets.ts';

function createMockPgDb() {
  return {
    query: async () => ({ rows: [], rowCount: 0 }),
    withTransaction: async (fn: any) => fn({ query: async () => ({ rows: [], rowCount: 0 }) }),
    mapUserRow: (r: any) => r,
    mapCampaignRow: (r: any) => r,
    mapAdUnitRow: (r: any) => r,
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

class MockNode {
  nodeType = 1;
  tagName: string;
  nodeName: string;
  style: Record<string, string> = {};
  attributes: Record<string, string> = {};
  children: MockNode[] = [];
  parentNode: MockNode | null = null;
  listeners: Record<string, Array<(ev?: any) => void>> = {};
  className = '';
  id = '';
  textContent = '';
  private _innerHTML = '';
  href = '';
  target = '';
  rel = '';
  src = '';
  alt = '';
  poster = '';
  muted = false;
  defaultMuted = false;
  autoplay = false;
  loop = false;
  playsInline = false;
  preload = '';
  volume = 1;
  currentTime = 0;
  duration = 15;
  paused = false;
  type = '';
  min = '';
  max = '';
  step = '';
  value = '';
  title = '';
  referrerPolicy = '';
  controls = false;

  classList = {
    contains: (cls: string) => this.className.split(/\s+/).includes(cls),
    add: (cls: string) => {
      if (!this.classList.contains(cls)) this.className = `${this.className} ${cls}`.trim();
    },
  };

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
    this.nodeName = this.tagName;
  }

  get innerHTML() {
    return this._innerHTML;
  }
  set innerHTML(val: string) {
    this._innerHTML = String(val || '');
    if (this._innerHTML === '') {
      this.children = [];
    }
  }

  get previousElementSibling(): MockNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.children.indexOf(this);
    if (idx <= 0) return null;
    return this.parentNode.children[idx - 1] || null;
  }

  setAttribute(k: string, v: string) {
    const val = String(v);
    this.attributes[k] = val;
    if (k === 'class') this.className = val;
    if (k === 'id') this.id = val;
    if (k === 'src') this.src = val;
  }

  getAttribute(k: string): string | null {
    if (k === 'class') return this.className || this.attributes[k] || null;
    if (k === 'id') return this.id || this.attributes[k] || null;
    if (k === 'src') return this.src || this.attributes[k] || null;
    return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null;
  }

  appendChild(child: MockNode) {
    if (child.parentNode) {
      const i = child.parentNode.children.indexOf(child);
      if (i >= 0) child.parentNode.children.splice(i, 1);
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  insertBefore(newNode: MockNode, refNode: MockNode | null) {
    if (!refNode) return this.appendChild(newNode);
    const idx = this.children.indexOf(refNode);
    if (idx < 0) return this.appendChild(newNode);
    newNode.parentNode = this;
    this.children.splice(idx, 0, newNode);
    return newNode;
  }

  removeChild(child: MockNode) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  addEventListener(type: string, cb: (ev?: any) => void) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(cb);
  }

  dispatchEvent(type: string, ev: any = {}) {
    const payload = {
      preventDefault: () => {},
      stopPropagation: () => {},
      clientX: 50,
      ...ev,
    };
    for (const cb of this.listeners[type] || []) {
      cb(payload);
    }
  }

  getBoundingClientRect() {
    return {
      left: 0,
      top: 0,
      right: 100,
      bottom: 100,
      width: 100,
      height: 100,
    };
  }

  play() {
    this.paused = false;
    this.dispatchEvent('play');
    this.dispatchEvent('playing');
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
    this.dispatchEvent('pause');
  }

  querySelectorAll(selector: string): MockNode[] {
    const results: MockNode[] = [];
    const visit = (n: MockNode) => {
      for (const c of n.children) {
        if (matchesSelector(c, selector)) results.push(c);
        visit(c);
      }
    };
    visit(this);
    return results;
  }

  querySelector(selector: string): MockNode | null {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function matchesSingleSelector(node: MockNode, sel: string): boolean {
  const s = sel.trim();
  if (!s) return false;
  let rem = s;
  const tagMatch = rem.match(/^([a-zA-Z0-9_-]+)/);
  if (tagMatch) {
    if (node.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
    rem = rem.slice(tagMatch[1].length);
  }
  while (rem.length > 0) {
    if (rem.startsWith('.')) {
      const m = rem.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m) break;
      if (!node.classList.contains(m[1])) return false;
      rem = rem.slice(m[0].length);
    } else if (rem.startsWith('#')) {
      const m = rem.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m) break;
      if (node.id !== m[1]) return false;
      rem = rem.slice(m[0].length);
    } else if (rem.startsWith(':not(')) {
      const end = rem.indexOf(')');
      if (end < 0) break;
      const inner = rem.slice(5, end);
      if (matchesSingleSelector(node, inner)) return false;
      rem = rem.slice(end + 1);
    } else if (rem.startsWith('[')) {
      const end = rem.indexOf(']');
      if (end < 0) break;
      const expr = rem.slice(1, end);
      const eq = expr.indexOf('=');
      if (eq < 0) {
        if (node.getAttribute(expr) === null) return false;
      } else {
        const attrRaw = expr.slice(0, eq);
        const valRaw = expr.slice(eq + 1).replace(/^["']|["']$/g, '');
        if (attrRaw.endsWith('*')) {
          const attrName = attrRaw.slice(0, -1);
          const actual = node.getAttribute(attrName) || '';
          if (!actual.includes(valRaw)) return false;
        } else {
          if (node.getAttribute(attrRaw) !== valRaw) return false;
        }
      }
      rem = rem.slice(end + 1);
    } else {
      break;
    }
  }
  return rem.length === 0;
}

function matchesSelector(node: MockNode, selector: string): boolean {
  return selector
    .split(',')
    .map((s) => s.trim())
    .some((part) => matchesSingleSelector(node, part));
}

function runSdkInVm(options: {
  sdkCode: string;
  baseUrl: string;
  innerWidth: number;
  pageOrigin?: string;
  pageHref?: string;
  clientIp?: string;
  setupDom: (doc: {
    head: MockNode;
    body: MockNode;
    createElement: (tag: string) => MockNode;
  }) => void;
}) {
  const root = new MockNode('html');
  const head = new MockNode('head');
  const body = new MockNode('body');
  root.appendChild(head);
  root.appendChild(body);

  const elementsById: Record<string, MockNode> = {};
  const listeners: Record<string, Array<(ev?: any) => void>> = {};
  const ioInstances: Array<{ cb: (entries: any[]) => void; targets: MockNode[] }> = [];
  const intervalCallbacks: Array<{ callback: (...args: any[]) => void; delay: number; active: boolean }> = [];

  const doc = {
    head,
    body,
    documentElement: root,
    visibilityState: 'visible',
    readyState: 'complete',
    fullscreenElement: null as any,
    createElement: (tag: string) => new MockNode(tag),
    createComment: (txt: string) => {
      const n = new MockNode('#comment');
      n.nodeType = 8;
      n.textContent = txt;
      return n;
    },
    getElementById: (id: string) => {
      if (elementsById[id]) return elementsById[id];
      return root.querySelector(`#${id}`);
    },
    querySelectorAll: (sel: string) => root.querySelectorAll(sel),
    querySelector: (sel: string) => root.querySelector(sel),
    addEventListener: (t: string, cb: (ev?: any) => void) => {
      if (!listeners[t]) listeners[t] = [];
      listeners[t].push(cb);
    },
  };

  options.setupDom({ head, body, createElement: doc.createElement });

  const sessionMap = new Map<string, string>();
  const hooksCapture: Record<string, any[]> = {
    step: [],
    render: [],
    unfilled: [],
    impression: [],
    click: [],
  };

  class MockIntersectionObserver {
    cb: (entries: any[]) => void;
    targets: MockNode[] = [];
    constructor(cb: (entries: any[]) => void) {
      this.cb = cb;
      ioInstances.push(this);
    }
    observe(target: MockNode) {
      this.targets.push(target);
    }
    disconnect() {}
  }

  const pageOrigin = options.pageOrigin || 'https://external-blog.example';
  const pageHref = options.pageHref || `${pageOrigin}/2026/12/video-post.html`;

  const win: any = {
    location: {
      href: pageHref,
      origin: pageOrigin,
      search: '',
    },
    screen: { width: options.innerWidth, height: 844 },
    innerWidth: options.innerWidth,
    innerHeight: 844,
    navigator: {
      webdriver: false,
      cookieEnabled: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36',
    },
    document: doc,
    sessionStorage: {
      getItem: (k: string) => sessionMap.get(k) ?? null,
      setItem: (k: string, v: string) => sessionMap.set(k, String(v)),
    },
    IntersectionObserver: MockIntersectionObserver,
    addEventListener: () => {},
    __shortlinkuSdkHooks: {
      onStep: (e: any) => hooksCapture.step.push(e),
      onRender: (e: any) => hooksCapture.render.push(e),
      onUnfilled: (e: any) => hooksCapture.unfilled.push(e),
      onImpression: (e: any) => hooksCapture.impression.push(e),
      onClick: (e: any) => hooksCapture.click.push(e),
    },
  };

  const sandbox: any = {
    window: win,
    document: doc,
    navigator: win.navigator,
    screen: win.screen,
    IntersectionObserver: MockIntersectionObserver,
    URL,
    Blob,
    Promise,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    RegExp,
    Error,
    encodeURIComponent,
    decodeURIComponent,
    setTimeout,
    clearTimeout,
    setInterval: (callback: (...args: any[]) => void, delay = 0) => {
      const timer = { callback, delay: Number(delay), active: true };
      intervalCallbacks.push(timer);
      return timer;
    },
    clearInterval: (timer: any) => {
      if (timer && typeof timer === 'object' && 'active' in timer) timer.active = false;
    },
    console,
    fetch: (url: string, init?: any) => {
      const headers = new Headers(init?.headers || {});
      headers.set('Origin', pageOrigin);
      if (options.clientIp) headers.set('x-forwarded-for', options.clientIp);
      const targetUrl = String(url || '').startsWith(options.baseUrl)
        ? String(url)
        : (() => {
            const parsed = new URL(String(url));
            return `${options.baseUrl}${parsed.pathname}${parsed.search}`;
          })();
      return globalThis.fetch(targetUrl, { ...init, headers });
    },
  };
  win.window = win;

  vm.runInNewContext(options.sdkCode, sandbox, { filename: 'ads.js' });

  return {
    root,
    body,
    win,
    hooksCapture,
    triggerInterval: (delay: number) => {
      for (const timer of intervalCallbacks) {
        if (timer.active && timer.delay === delay) timer.callback();
      }
    },
    triggerIntersectionVisible: () => {
      for (const inst of ioInstances) {
        for (const t of inst.targets) {
          inst.cb([{ target: t, isIntersecting: true, intersectionRatio: 0.9 }]);
        }
      }
    },
  };
}

async function runTests() {
  const app = express();
  app.use(express.json());
  app.use(express.text({ type: ['text/plain', 'application/json'] }));

  // Sample real minimal MP4 & invalid endpoints served by the test HTTP server
  app.head('/media/valid-portrait.mp4', (_req, res) => {
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Length', '64');
    res.status(200).end();
  });
  app.get('/media/valid-portrait.mp4', (_req, res) => {
    res.setHeader('Content-Type', 'video/mp4');
    res.status(200).send(Buffer.from('00000018667479706d703432', 'hex'));
  });
  app.head('/media/fake-html.mp4', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send('<html><body>Not a video</body></html>');
  });
  app.get('/media/fake-html.mp4', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send('<html><body>Not a video</body></html>');
  });
  app.get('/media/missing-404.mp4', (_req, res) => {
    res.status(404).send('Not Found');
  });

  const platformStore: Record<string, any> = {
    users: {
      pub_1: {
        uid: 'pub_1',
        role: 'user',
        availableBalance: 0,
        balance: 0,
        escrowBalance: 0,
        totalEarnings: 0,
      },
      adv_1: {
        uid: 'adv_1',
        role: 'advertiser',
        advertiserBalance: 250,
        promoCreditBalance: 0,
      },
    },
    websites: {
      site_ext: {
        id: 'site_ext',
        userId: 'pub_1',
        name: 'External Blogger Site',
        domain: 'external-blog.example',
        category: 'technology',
        verificationStatus: 'verified',
      },
      site_blogger: {
        id: 'site_blogger',
        userId: 'pub_1',
        name: 'My Blogger Blog',
        domain: 'myblog.blogspot.com',
        category: 'technology',
        verificationStatus: 'verified',
      },
    },
    publisherAdUnits: {
      unit_video_blogger: {
        id: 'unit_video_blogger',
        userId: 'pub_1',
        websiteId: 'site_blogger',
        websiteName: 'My Blogger Blog',
        websiteDomain: 'myblog.blogspot.com',
        name: 'Blogger Video Responsive Unit',
        format: 'video',
        size: 'responsive',
        status: 'active',
        approvalStatus: 'approved',
        impressions: 0,
        clicks: 0,
        earningsUsd: 0,
      },
      unit_video_resp: {
        id: 'unit_video_resp',
        userId: 'pub_1',
        websiteId: 'site_ext',
        websiteName: 'External Blogger Site',
        websiteDomain: 'external-blog.example',
        name: 'Video Responsive Unit',
        format: 'video',
        size: 'responsive',
        status: 'active',
        approvalStatus: 'approved',
        impressions: 0,
        clicks: 0,
        earningsUsd: 0,
      },
      unit_video_fixed: {
        id: 'unit_video_fixed',
        userId: 'pub_1',
        websiteId: 'site_ext',
        websiteName: 'External Blogger Site',
        websiteDomain: 'external-blog.example',
        name: 'Video Fixed 300x600 Unit',
        format: 'video',
        size: '300x600',
        status: 'active',
        approvalStatus: 'approved',
        impressions: 0,
        clicks: 0,
        earningsUsd: 0,
      },
      unit_banner_resp: {
        id: 'unit_banner_resp',
        userId: 'pub_1',
        websiteId: 'site_ext',
        websiteName: 'External Blogger Site',
        websiteDomain: 'external-blog.example',
        name: 'Responsive Banner Unit',
        format: 'responsive_banner',
        size: 'responsive',
        status: 'active',
        approvalStatus: 'approved',
        impressions: 0,
        clicks: 0,
        earningsUsd: 0,
      },
    },
    campaigns: {},
    transactions: {},
    notifications: {},
    blockedAds: {},
    settings: {
      adsScriptEnabled: true,
      adsScriptVersion: 'v3.0.0-test',
      popupAdsEnabled: true,
      interstitialAdsEnabled: true,
      adSourcePriority: 'shortlinku_only',
      fallbackAdEnabled: true,
    },
  };
  ensureAntiFraudStoreState(platformStore);

  const server = http.createServer(app);
  attachAdNetworkExtension({
    app,
    httpServer: server,
    platformStore,
    scheduleSaveStore: () => {},
    saveStoreNow: () => {},
    pgDb: createMockPgDb() as any,
    verifyFirebaseTokenDetails: async () => null,
    verifyAdminToken: () => null,
    resolveAdminActor: async () => null,
    analyzeVisitor: (req, _linkId, overrideRef) => ({
      ipHash: hashPseudonym(String(req.headers['x-forwarded-for'] || '203.0.113.42'), 'ip'),
      country: 'ID',
      device: 'desktop',
      browser: 'Chrome',
      os: 'Android',
      referrer: String(overrideRef || req.headers.referer || 'https://external-blog.example/post'),
      isValid: true,
      isBot: false,
      fraudReason: '',
    }),
    detectCountry: () => 'ID',
    getClientIp: (req) => String(req.headers['x-forwarded-for'] || '203.0.113.42'),
    getLivePlatformSettings: async () => platformStore.settings,
    computeEarnedAmount: async () => ({ cpmRate: 1, earnedAmount: 0.001 }),
    v1Auth: (_req, _res, next) => next(),
    isUrlSafe: () => ({ safe: true }),
    isOutboundUrlSafe: async () => ({ safe: true }),
    adminTokenSecret: 'test_hmac_secret_video_ads',
    generateSlug: () => 'vidtest',
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Verify /ads.js loads & compiles cleanly with zero syntax errors
    const sdkResp = await fetch(`${baseUrl}/ads.js`, {
      headers: { Origin: 'https://external-blog.example' },
    });
    assert.equal(sdkResp.status, 200, 'GET /ads.js returns 200');
    assert.equal(sdkResp.headers.get('access-control-allow-origin'), '*', '/ads.js ACAO is *');
    assert.equal(sdkResp.headers.get('cross-origin-resource-policy'), 'cross-origin', '/ads.js CORP is cross-origin');
    const sdkCode = await sdkResp.text();
    assert.doesNotThrow(() => new vm.Script(sdkCode), '/ads.js parses cleanly as valid JS');

    // Helper to seed active campaigns cleanly per test scenario
    const setCampaigns = (campaigns: Record<string, any>) => {
      platformStore.campaigns = campaigns;
    };

    const bannerCampaign = {
      id: 'cmp_banner_high_bid',
      advertiserId: 'adv_1',
      name: 'High Bid Banner',
      title: 'Banner Ads Campaign',
      description: 'Should never appear inside a Video Ad Unit',
      destinationUrl: 'https://advertiser.example/banner',
      imageUrl: `${baseUrl}/media/poster.jpg`,
      videoUrl: '',
      adType: 'banner',
      bannerSize: 'responsive',
      pricingModel: 'cpm',
      bidRate: 500,
      dailyBudget: 1000,
      totalBudget: 5000,
      spentBudget: 0,
      status: 'active',
    };

    const validVideoCampaign = {
      id: 'cmp_video_valid',
      advertiserId: 'adv_1',
      name: 'Portrait 9:16 Video Campaign',
      title: 'Promo Video 9:16 Shortlinku',
      description: 'Video produk portrait vertical.',
      callToAction: 'Coba Sekarang',
      destinationUrl: 'https://advertiser.example/video-offer',
      imageUrl: `${baseUrl}/media/poster.jpg`,
      videoUrl: `${baseUrl}/media/valid-portrait.mp4`,
      videoOrientation: 'portrait',
      videoWidth: 1080,
      videoHeight: 1920,
      adType: 'video',
      bannerSize: 'responsive',
      pricingModel: 'cpm',
      bidRate: 12,
      dailyBudget: 1000,
      totalBudget: 5000,
      spentBudget: 0,
      status: 'active',
    };

    // ---------------------------------------------------------
    // SCENARIO 4: Video Ads WITHOUT inventory (only Banner active)
    // ---------------------------------------------------------
    setCampaigns({ cmp_banner_high_bid: bannerCampaign });
    for (const q of ['', '?test=1&preview=1', '?wd=1&jsOk=0']) {
      const noFillResp = await fetch(`${baseUrl}/api/ad-unit/serve/unit_video_resp${q}`, {
        headers: { Origin: 'https://external-blog.example' },
      });
      const noFillJson: any = await noFillResp.json();
      assert.equal(noFillJson.filled, false, `Scenario 4 (${q || 'live'}): Video unit without video inventory must NOT fill`);
      assert.equal(noFillJson.noFill, true, `Scenario 4 (${q || 'live'}): Strict No Fill flag must be true`);
      assert.equal(noFillJson.useGoogleAdSense, false, `Scenario 4 (${q || 'live'}): Google AdSense fallback must be false`);
      assert.equal(noFillJson.ad, undefined, `Scenario 4 (${q || 'live'}): Must not include banner fallback ad`);
    }
    console.log('PASS [Scenario 4]: Video Ads without video inventory returns Strict No Fill (live, test mode, and high-risk fallback)');

    // ---------------------------------------------------------
    // SCENARIO 5: Video Ads WITH invalid/unreachable/non-video URLs
    // ---------------------------------------------------------
    setCampaigns({
      cmp_banner_high_bid: bannerCampaign,
      cmp_vid_404: { ...validVideoCampaign, id: 'cmp_vid_404', videoUrl: `${baseUrl}/media/missing-404.mp4` },
      cmp_vid_html: { ...validVideoCampaign, id: 'cmp_vid_html', videoUrl: `${baseUrl}/media/fake-html.mp4` },
      cmp_vid_img: { ...validVideoCampaign, id: 'cmp_vid_img', videoUrl: `${baseUrl}/media/photo.jpg` },
      cmp_vid_bad_scheme: { ...validVideoCampaign, id: 'cmp_vid_bad_scheme', videoUrl: 'javascript:alert(1)' },
    });
    const invalidVidResp = await fetch(`${baseUrl}/api/ad-unit/serve/unit_video_resp`);
    const invalidVidJson: any = await invalidVidResp.json();
    assert.equal(invalidVidJson.filled, false, 'Scenario 5: Invalid/404/HTML/image video URLs must all be rejected');
    assert.equal(invalidVidJson.reason, 'no_video_inventory', 'Scenario 5: Reason is no_video_inventory');
    console.log('PASS [Scenario 5]: Video Ads rejects 404, text/html, image, and unsafe video URLs with Strict No Fill');


    // ---------------------------------------------------------
    // SCENARIO 10: Responsive Banner strict format
    // ---------------------------------------------------------
    const nativeWrongFormat = {
      ...bannerCampaign,
      id: 'cmp_native_wrong_format',
      adType: 'native',
      bidRate: 9999,
    };

    setCampaigns({
      cmp_banner_format_test: { ...bannerCampaign, id: 'cmp_banner_format_test' },
      cmp_native_wrong_format: nativeWrongFormat,
    });

    const responsiveFormatResp = await fetch(
      `${baseUrl}/api/ad-unit/serve/unit_banner_resp`,
      { headers: { Origin: 'https://external-blog.example' } }
    );
    const responsiveFormatJson: any = await responsiveFormatResp.json();

    assert.equal(responsiveFormatJson.filled, true, 'Scenario 10: Responsive Banner should find eligible banner inventory');
    assert.equal(responsiveFormatJson.ad?.id, 'cmp_banner_format_test', 'Scenario 10: Responsive Banner must reject higher-bid Native creative');
    assert.equal(responsiveFormatJson.ad?.adType, 'banner', 'Scenario 10: Responsive Banner must return banner creative only');
    console.log('PASS [Scenario 10]: Responsive Banner rejects non-banner creative even when its bid is higher');

    // ---------------------------------------------------------
    // SCENARIO 11: Display Banner strict format
    // ---------------------------------------------------------
    platformStore.publisherAdUnits.unit_display_test = {
      ...platformStore.publisherAdUnits.unit_banner_resp,
      id: 'unit_display_test',
      name: 'Strict Display Banner Test',
      format: 'display_banner',
    };

    setCampaigns({
      cmp_display_banner_test: { ...bannerCampaign, id: 'cmp_display_banner_test' },
      cmp_display_native_wrong: {
        ...nativeWrongFormat,
        id: 'cmp_display_native_wrong',
        bidRate: 9999,
      },
    });

    const displayFormatResp = await fetch(
      `${baseUrl}/api/ad-unit/serve/unit_display_test`,
      { headers: { Origin: 'https://external-blog.example' } }
    );
    const displayFormatJson: any = await displayFormatResp.json();

    assert.equal(displayFormatJson.filled, true, 'Scenario 11: Display Banner should find eligible banner inventory');
    assert.equal(displayFormatJson.ad?.id, 'cmp_display_banner_test', 'Scenario 11: Display Banner must reject Native creative');
    assert.ok(
      ['banner', 'display', 'image'].includes(displayFormatJson.ad?.adType),
      'Scenario 11: Display Banner must return a banner-compatible creative'
    );
    console.log('PASS [Scenario 11]: Display Banner rejects non-banner creative');

    // ---------------------------------------------------------
    // SCENARIO 12: blockedIds campaign rotation
    // ---------------------------------------------------------
    setCampaigns({
      cmp_rotation_first: {
        ...bannerCampaign,
        id: 'cmp_rotation_first',
        bidRate: 500,
      },
      cmp_rotation_second: {
        ...bannerCampaign,
        id: 'cmp_rotation_second',
        title: 'Second Rotation Banner',
        bidRate: 100,
      },
    });

    const rotationResp = await fetch(
      `${baseUrl}/api/ad-unit/serve/unit_banner_resp?blockedIds=cmp_rotation_first`,
      { headers: { Origin: 'https://external-blog.example' } }
    );
    const rotationJson: any = await rotationResp.json();

    assert.equal(rotationJson.filled, true, 'Scenario 12: Rotation should find another eligible campaign');
    assert.equal(rotationJson.ad?.id, 'cmp_rotation_second', 'Scenario 12: blockedIds must exclude the previously served campaign');
    console.log('PASS [Scenario 12]: blockedIds selects a different eligible banner campaign');

    // ---------------------------------------------------------
    // SCENARIO 1 + 6 + 9: Video Ads + Responsive + External CORS + Desktop Viewport (1280px)
    // ---------------------------------------------------------
    setCampaigns({
      cmp_banner_high_bid: bannerCampaign,
      cmp_video_valid: validVideoCampaign,
    });
    const desktopVm = runSdkInVm({
      sdkCode,
      baseUrl,
      innerWidth: 1280,
      pageOrigin: 'https://external-blog.example',
      setupDom: ({ body, createElement }) => {
        const slot = createElement('div');
        slot.className = 'shortlinku-ad';
        slot.setAttribute('data-unit', 'unit_video_resp');
        slot.setAttribute('data-format', 'video');
        slot.setAttribute('data-size', 'responsive');
        body.appendChild(slot);
      },
    });
    await new Promise((r) => setTimeout(r, 350));

    if (desktopVm.hooksCapture.render.length !== 1) {
      console.error('SDK DEBUG LOGS:', JSON.stringify(desktopVm.win.ShortlinkuAdNetwork?.logs, null, 2));
      console.error('HOOKS CAPTURE:', JSON.stringify(desktopVm.hooksCapture, null, 2));
    }
    assert.equal(desktopVm.hooksCapture.render.length, 1, 'Scenario 1: Video campaign rendered cleanly');
    assert.equal(desktopVm.hooksCapture.render[0].ad.id, 'cmp_video_valid', 'Scenario 1: Matched ONLY video campaign despite banner having higher bid');
    assert.equal(desktopVm.hooksCapture.render[0].ad.videoMimeType, 'video/mp4', 'Scenario 1: Verified video/mp4 MIME');
    assert.equal(desktopVm.hooksCapture.impression.length, 0, 'Scenario 1: Zero premature impressions before media ready + viewability');

    const desktopModal = desktopVm.body.querySelector('.slu-modal');
    assert.ok(desktopModal, 'Scenario 1/9: Video modal (.slu-modal) mounted via Shadow/DOM host');
    assert.equal(desktopModal!.getAttribute('data-format'), 'video', 'Scenario 1/9: data-format="video" attribute set');
    assert.equal(desktopModal!.getAttribute('data-orientation'), 'portrait', 'Scenario 1/9: data-orientation="portrait" attribute set');

    const desktopStage = desktopModal!.querySelector('.slu-stage');
    assert.ok(desktopStage, 'Scenario 1/9: Video stage (.slu-stage) mounted inside modal');

    const desktopVideo = desktopStage!.querySelector('video');
    assert.ok(desktopVideo, 'Scenario 1: Actual <video> HTML5 element rendered');
    assert.equal(desktopVideo!.src, `${baseUrl}/media/valid-portrait.mp4`, 'Scenario 1: Video src points to valid MP4');
    assert.equal(desktopVideo!.muted, false, 'Scenario 1: Unmuted autoplay attempt enabled per current SDK');
    assert.equal(desktopVideo!.playsInline, true, 'Scenario 1: playsInline enabled');
    assert.equal(desktopVideo!.controls, false, 'Scenario 1: Native browser controls disabled');

    const buttons = desktopStage!.querySelectorAll('button').map((b) => b.textContent);
    assert.ok(buttons.includes('Report Ad'), 'Scenario 1: Report Ad button present');
    assert.ok(desktopStage!.querySelector('.slu-closebtn'), 'Scenario 1/9: Close button present');
    assert.ok(desktopStage!.querySelector('.slu-skipbtn'), 'Scenario 1/9: Skip Ad button present');
    assert.ok(desktopStage!.querySelector('.slu-soundplay'), 'Scenario 1: Play with Sound fallback button present');
    assert.equal(desktopStage!.querySelector('input'), null, 'Scenario 1: No legacy volume slider per current SDK');

    // Media becomes ready & starts playing -> IntersectionObserver visible >= 1s -> 1 valid impression
    desktopVideo!.dispatchEvent('loadeddata');
    desktopVideo!.dispatchEvent('playing');
    desktopVm.triggerIntersectionVisible();
    await new Promise((r) => setTimeout(r, 1200));
    assert.equal(desktopVm.hooksCapture.impression.length, 1, 'Scenario 1/6: Exactly 1 valid impression recorded after media playing + viewability');

    // Triggering loadeddata/canplay/playing again must NOT double-fire impression
    desktopVideo!.dispatchEvent('canplay');
    desktopVideo!.dispatchEvent('playing');
    await new Promise((r) => setTimeout(r, 1100));
    assert.equal(desktopVm.hooksCapture.impression.length, 1, 'Scenario 1: Zero duplicate impressions on repeat media events');

    // Click CTA button inside .slu-footer -> click fires once; repeat click deduped by token
    const ctaLink = desktopModal!.querySelector('.slu-cta')!;
    assert.ok(ctaLink, 'Scenario 1/6: CTA link (.slu-cta) present in modal footer');
    ctaLink.dispatchEvent('click');
    ctaLink.dispatchEvent('click');
    assert.equal(desktopVm.hooksCapture.click.length, 1, 'Scenario 1/6: CTA click recorded exactly once (deduped on repeat click)');
    console.log('PASS [Scenario 1, 6, 9]: Video Ads .slu-modal/.slu-stage portrait player, CORS serving, viewability-gated impression & deduped CTA click verified');

    // Also test runtime <video> error event transitioning cleanly to Strict No Fill without impressions
    const errVm = runSdkInVm({
      sdkCode,
      baseUrl,
      innerWidth: 1280,
      setupDom: ({ body, createElement }) => {
        const slot = createElement('div');
        slot.className = 'shortlinku-ad';
        slot.setAttribute('data-unit', 'unit_video_resp');
        slot.setAttribute('data-format', 'video');
        slot.setAttribute('data-size', 'responsive');
        body.appendChild(slot);
      },
    });
    await new Promise((r) => setTimeout(r, 120));
    const errVideo = errVm.body.querySelector('video')!;
    errVideo.dispatchEvent('error');
    assert.equal(errVm.hooksCapture.unfilled.length, 1, 'Scenario 5b: Media error triggers onUnfilled cleanly');
    assert.equal(errVm.hooksCapture.unfilled[0].reason, 'video_media_load_failed', 'Scenario 5b: No Fill reason is video_media_load_failed');
    assert.equal(errVm.body.querySelector('video'), null, 'Scenario 5b: Broken video player cleared without banner fallback');

    // ---------------------------------------------------------
    // SCENARIO 2: Video Ads + Fixed Size (300x600)
    // ---------------------------------------------------------
    const fixedVm = runSdkInVm({
      sdkCode,
      baseUrl,
      innerWidth: 1280,
      setupDom: ({ body, createElement }) => {
        const slot = createElement('div');
        slot.className = 'shortlinku-ad';
        slot.setAttribute('data-unit', 'unit_video_fixed');
        slot.setAttribute('data-format', 'video');
        slot.setAttribute('data-size', '300x600');
        body.appendChild(slot);
      },
    });
    await new Promise((r) => setTimeout(r, 120));
    const fixedModal = fixedVm.body.querySelector('.slu-modal');
    assert.ok(fixedModal, 'Scenario 2: Fixed size Video Ad Unit renders .slu-modal video player');
    assert.equal(fixedModal!.getAttribute('data-orientation'), 'portrait', 'Scenario 2: Preserves portrait orientation');
    assert.ok(fixedModal!.querySelector('.slu-stage'), 'Scenario 2: Renders .slu-stage inside modal');
    console.log('PASS [Scenario 2]: Video Ads + fixed size (300x600) preserves 9:16 Portrait Video Player');

    // ---------------------------------------------------------
    // SCENARIO 3: Banner Ads + Responsive (No regression)
    // ---------------------------------------------------------
    const bannerVm = runSdkInVm({
      sdkCode,
      baseUrl,
      innerWidth: 1280,
      setupDom: ({ body, createElement }) => {
        const slot = createElement('div');
        slot.className = 'shortlinku-ad';
        slot.setAttribute('data-unit', 'unit_banner_resp');
        slot.setAttribute('data-format', 'responsive_banner');
        slot.setAttribute('data-size', 'responsive');
        body.appendChild(slot);
      },
    });
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(bannerVm.hooksCapture.render.length, 1, 'Scenario 3: Banner Ads + Responsive filled');
    assert.equal(bannerVm.hooksCapture.render[0].ad.id, 'cmp_banner_high_bid', 'Scenario 3: Banner unit receives Banner campaign');
    assert.equal(bannerVm.body.querySelector('.slu-modal'), null, 'Scenario 3: Banner unit uses Banner renderer (not video modal)');
    console.log('PASS [Scenario 3]: Banner Ads + Responsive renders normally without regression');

    // ---------------------------------------------------------
    // SCENARIO 13: Automatic SDK Banner Rotation (60 seconds)
    // ---------------------------------------------------------
    setCampaigns({
      cmp_rotation_sdk_second: {
        ...bannerCampaign,
        id: 'cmp_rotation_sdk_second',
        title: 'Second SDK Rotation Banner',
        bidRate: 100,
      },
    });

    bannerVm.triggerInterval(60000);
    await new Promise((r) => setTimeout(r, 180));

    assert.equal(
      bannerVm.hooksCapture.render.length,
      2,
      'Scenario 13: SDK timer must render a second banner after rotation'
    );
    assert.equal(
      bannerVm.hooksCapture.render[1].ad.id,
      'cmp_rotation_sdk_second',
      'Scenario 13: SDK rotation must request and render a different campaign'
    );
    assert.equal(
      bannerVm.body.querySelector('.slu-modal'),
      null,
      'Scenario 13: Banner rotation must not create a video modal'
    );
    console.log('PASS [Scenario 13]: 60-second SDK timer rotates to a different banner campaign');

    // Restore video inventory for the following independent SDK scenarios.
    setCampaigns({
      cmp_banner_high_bid: bannerCampaign,
      cmp_video_valid: validVideoCampaign,
    });

    // ---------------------------------------------------------
    // SCENARIO 7: Blogger XML Embed Compatibility + bindScriptAttributes
    // ---------------------------------------------------------
    const bloggerSnippet = buildUniversalAdEmbedSnippet(
      { id: 'unit_video_resp', name: 'Blogger Video Slot', format: 'video', size: 'responsive' },
      'blogger',
      { sdkBaseUrl: 'https://ads.shortlinku.example' }
    );
    assert.match(bloggerSnippet, /data-format="video"/, 'Scenario 7: Blogger snippet preserves data-format="video"');
    assert.match(bloggerSnippet, /data-ad-format="video"/, 'Scenario 7: Blogger script preserves data-ad-format="video"');
    assert.match(bloggerSnippet, /data-size="responsive"/, 'Scenario 7: Blogger snippet preserves data-size="responsive"');
    assert.match(bloggerSnippet, /async="async"/, 'Scenario 7: Blogger XML boolean attribute async="async" valid');
    assert.ok(!/&(?!amp;|lt;|gt;|quot;|apos;)/.test(bloggerSnippet), 'Scenario 7: Blogger snippet contains zero unescaped ampersands');
    const testSnippet = buildTestPlacementSnippet('unit_video_resp', 'responsive', 'https://ads.shortlinku.example', 'video');
    assert.match(testSnippet, /data-format="video"/, 'Scenario 7: Test placement snippet preserves data-format="video"');

    // Simulate script-only Blogger embed where <div> didn't pre-exist and SDK bindScriptAttributes() builds slot dynamically
    const bloggerVm = runSdkInVm({
      sdkCode,
      baseUrl,
      innerWidth: 1024,
      pageOrigin: 'https://myblog.blogspot.com',
      clientIp: '198.51.100.77',
      setupDom: ({ body, createElement }) => {
        const s = createElement('script');
        s.setAttribute('src', `${baseUrl}/ads.js?unit=unit_video_blogger`);
        s.setAttribute('data-ad-unit', 'unit_video_blogger');
        s.setAttribute('data-ad-format', 'video');
        s.setAttribute('data-size', 'responsive');
        body.appendChild(s);
      },
    });
    await new Promise((r) => setTimeout(r, 150));
    const boundSlot = bloggerVm.body.querySelector('.shortlinku-ad');
    assert.ok(boundSlot, 'Scenario 7: Dynamic Blogger script mount created .shortlinku-ad slot');
    assert.equal(boundSlot!.getAttribute('data-format'), 'video', 'Scenario 7: Bound slot preserved data-format="video"');
    assert.equal(boundSlot!.getAttribute('data-size'), 'responsive', 'Scenario 7: Bound slot preserved data-size="responsive"');
    assert.ok(bloggerVm.body.querySelector('.slu-modal'), 'Scenario 7: Dynamic Blogger mount rendered .slu-modal Video player');
    console.log('PASS [Scenario 7]: Blogger XML-safe snippet & dynamic script attribute binding verified');

    // ---------------------------------------------------------
    // SCENARIO 8: Mobile Viewport (375px width)
    // ---------------------------------------------------------
    const mobileVm = runSdkInVm({
      sdkCode,
      baseUrl,
      innerWidth: 375,
      clientIp: '198.51.100.88',
      setupDom: ({ body, createElement }) => {
        const slot = createElement('div');
        slot.className = 'shortlinku-ad';
        slot.setAttribute('data-unit', 'unit_video_resp');
        slot.setAttribute('data-format', 'video');
        slot.setAttribute('data-size', 'responsive');
        body.appendChild(slot);
      },
    });
    await new Promise((r) => setTimeout(r, 150));
    const mobileModal = mobileVm.body.querySelector('.slu-modal');
    if (!mobileModal) {
      console.error('MOBILE VM LOGS:', JSON.stringify(mobileVm.win.ShortlinkuAdNetwork?.logs, null, 2));
      console.error('MOBILE HOOKS:', JSON.stringify(mobileVm.hooksCapture, null, 2));
    }
    assert.ok(mobileModal, 'Scenario 8: Mobile viewport (375px) renders .slu-modal Video player');
    assert.equal(mobileModal!.getAttribute('data-orientation'), 'portrait', 'Scenario 8: Maintains portrait orientation on Mobile');
    assert.ok(mobileModal!.querySelector('.slu-stage'), 'Scenario 8: Renders .slu-stage on Mobile');
    console.log('PASS [Scenario 8]: Mobile viewport (375px) responsive portrait rendering verified');

    // ---------------------------------------------------------
    // LABEL SIMPLIFICATION VERIFICATION (TASK 2)
    // ---------------------------------------------------------
    const pubSrc = fs.readFileSync('src/components/publisher/PublisherAdUnitsTab.tsx', 'utf8');
    const advSrc = fs.readFileSync('src/components/AdvertiserDashboard.tsx', 'utf8');
    for (const deprecated of [
      'Editorial / Kartu Sponsor',
      'Fullscreen Overlay',
      'Terkontrol & Izin Admin',
      'Fullscreen Portrait 9:16',
      'Rekomendasi / Pendamping Artikel',
      'Pop-up Ads (Terkontrol)',
    ]) {
      assert.ok(!pubSrc.includes(deprecated), `Task 2: PublisherAdUnitsTab.tsx removed deprecated text "${deprecated}"`);
      assert.ok(!advSrc.includes(deprecated), `Task 2: AdvertiserDashboard.tsx removed deprecated text "${deprecated}"`);
    }
    for (const required of ['Native Ads', 'Interstitial Ads', 'Pop-up Ads', 'Video Ads']) {
      assert.ok(pubSrc.includes(required), `Task 2: PublisherAdUnitsTab.tsx contains unified label "${required}"`);
      assert.ok(advSrc.includes(required), `Task 2: AdvertiserDashboard.tsx contains unified label "${required}"`);
    }
    for (const untouched of ['Responsive Ads (Otomatis)', 'In-Article Ads', 'In-Feed Ads', 'Sticky Ads', 'Anchor Ads', 'Multiplex Ads', 'Mobile Ads']) {
      assert.ok(pubSrc.includes(untouched), `Task 2: Other format label "${untouched}" remained untouched`);
    }
    console.log('PASS [Task 2]: All 4 simplified ad format labels verified across Publisher & Advertiser dashboards without altering enum keys');

    console.log('\nALL VIDEO ADS & FORMAT SIMPLIFICATION TESTS PASSED.');
  } finally {
    server.close();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
