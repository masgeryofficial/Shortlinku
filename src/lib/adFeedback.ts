import { collection, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { auth, db } from './firebase';
import { AdCampaign, AdPublicDisclosure } from '../types';

export const HELP_AD_URL =
  'https://ais-pre-mrijo6w5y63idgaknw3ozm-528889120683.asia-east1.run.app/help';
export const ABOUTADS_OPTOUT_URL = 'https://optout.aboutads.info/';

export const STOP_AD_REASONS = [
  'Iklan tidak pantas',
  'Saya tidak tertarik dengan aplikasi ini',
  'Saya sudah terlalu sering melihat iklan ini',
] as const;

export type StopAdReason = (typeof STOP_AD_REASONS)[number];

const BLOCKED_IDS_STORAGE_KEY = 'shortlinku_blocked_ads_v1';
const BLOCKED_META_STORAGE_KEY = 'shortlinku_blocked_ads_meta_v1';
const WHY_CONTEXT_STORAGE_KEY = 'shortlinku_why_this_ad_ctx_v1';

export interface LocalBlockedAdRecord {
  campaignId: string;
  advertiserId?: string;
  reason?: string;
  sourcePath?: string;
  createdAt: string;
}

export function getLocalBlockedAdIds(): string[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(BLOCKED_IDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? Array.from(new Set(parsed.map((x) => String(x || '').trim()).filter(Boolean)))
      : [];
  } catch {
    return [];
  }
}

export function getLocalBlockedAdMeta(): LocalBlockedAdRecord[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(BLOCKED_META_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => x?.campaignId) : [];
  } catch {
    return [];
  }
}

export function addLocalBlockedAd(record: LocalBlockedAdRecord): string[] {
  const cleanId = String(record.campaignId || '').trim();
  if (!cleanId) return getLocalBlockedAdIds();
  const nextIds = Array.from(new Set([...getLocalBlockedAdIds(), cleanId]));
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(BLOCKED_IDS_STORAGE_KEY, JSON.stringify(nextIds));
      const meta = getLocalBlockedAdMeta().filter((m) => m.campaignId !== cleanId);
      meta.unshift({ ...record, campaignId: cleanId });
      window.localStorage.setItem(BLOCKED_META_STORAGE_KEY, JSON.stringify(meta.slice(0, 200)));
    }
  } catch {
    // ignore storage quota errors
  }
  return nextIds;
}

export function mergeBlockedIdsIntoLocal(ids: string[]): string[] {
  const merged = Array.from(
    new Set([...getLocalBlockedAdIds(), ...ids.map((x) => String(x || '').trim()).filter(Boolean)])
  );
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(BLOCKED_IDS_STORAGE_KEY, JSON.stringify(merged));
    }
  } catch {
    // ignore storage quota errors
  }
  return merged;
}

export async function fetchUserBlockedAdIds(uid?: string): Promise<string[]> {
  const merged = new Set<string>(getLocalBlockedAdIds());
  const targetUid = uid || auth.currentUser?.uid;
  if (!targetUid) return Array.from(merged);

  try {
    const snap = await getDocs(
      query(collection(db, 'blocked_ads'), where('userId', '==', targetUid))
    );
    snap.docs.forEach((d) => {
      const data = d.data() as { campaignId?: string };
      if (data?.campaignId) merged.add(String(data.campaignId));
    });
  } catch {
    // fallback to API
  }

  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => '');
    if (idToken) {
      const resp = await fetch('/api/user/blocked-ads', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        const ids: string[] = Array.isArray(data?.campaignIds) ? data.campaignIds : [];
        ids.forEach((id) => merged.add(String(id)));
      }
    }
  } catch {
    // ignore network error
  }

  return mergeBlockedIdsIntoLocal(Array.from(merged));
}

export async function syncBlockedAdsForUser(uid: string): Promise<string[]> {
  const localIds = getLocalBlockedAdIds();
  const localMeta = getLocalBlockedAdMeta();
  const payloadItems: LocalBlockedAdRecord[] = localIds.map((cid) => {
    const meta = localMeta.find((m) => m.campaignId === cid);
    return (
      meta || {
        campaignId: cid,
        reason: 'Diblokir oleh pengguna',
        createdAt: new Date().toISOString(),
      }
    );
  });

  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => '');
    if (idToken && payloadItems.length > 0) {
      const resp = await fetch('/api/user/blocked-ads/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ items: payloadItems }),
      });
      if (resp.ok) {
        const data = await resp.json();
        const srvIds: string[] = Array.isArray(data?.campaignIds) ? data.campaignIds : [];
        return mergeBlockedIdsIntoLocal(srvIds);
      }
    }
  } catch {
    // fallback to Firestore query
  }

  return fetchUserBlockedAdIds(uid);
}

export async function submitAdReportAndBlock(params: {
  campaignId: string;
  campaignTitle?: string;
  advertiserId?: string;
  reason: string;
  sourcePath?: string;
}): Promise<{ report?: any; disclosure?: AdPublicDisclosure }> {
  const now = new Date().toISOString();
  const cleanCid = String(params.campaignId || '').trim();
  const cleanSource =
    params.sourcePath ||
    (typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/');

  addLocalBlockedAd({
    campaignId: cleanCid,
    advertiserId: params.advertiserId,
    reason: params.reason,
    sourcePath: cleanSource,
    createdAt: now,
  });

  let idToken = '';
  const currentUser = auth.currentUser;
  if (currentUser) {
    idToken = await currentUser.getIdToken().catch(() => '');
  }

  let serverRes: { report?: any; disclosure?: AdPublicDisclosure } = {};
  try {
    const resp = await fetch('/api/public/ad-report', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({
        campaignId: cleanCid,
        campaignTitle: params.campaignTitle,
        reason: params.reason,
        sourcePath: cleanSource,
      }),
    });
    if (resp.ok) {
      serverRes = await resp.json();
    }
  } catch {
    // non-fatal, continue with Firestore persistence fallback
  }

  if (currentUser?.uid && cleanCid) {
    const blockId = `blk_${currentUser.uid}_${cleanCid}`
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 150);
    void setDoc(doc(db, 'blocked_ads', blockId), {
      id: blockId,
      userId: currentUser.uid,
      campaignId: cleanCid,
      ...(params.advertiserId ? { advertiserId: params.advertiserId } : {}),
      reason: params.reason.slice(0, 300),
      sourcePath: cleanSource.slice(0, 300),
      createdAt: now,
    }).catch(() => {});
  }

  return serverRes;
}

export function buildDisclosureFromCampaign(
  cmp: Partial<AdCampaign> & { id?: string }
): AdPublicDisclosure {
  const countries = Array.isArray(cmp.geoTargetCountries) ? cmp.geoTargetCountries : [];
  const categories = Array.isArray(cmp.targetCategories) ? cmp.targetCategories : [];
  const devices = Array.isArray(cmp.targetDevices) ? cmp.targetDevices : [];
  const osList = Array.isArray(cmp.targetOS) ? cmp.targetOS : [];
  const browsers = Array.isArray(cmp.targetBrowsers) ? cmp.targetBrowsers : [];
  const langs = Array.isArray(cmp.targetLanguages) ? cmp.targetLanguages : [];
  const segments = Array.isArray(cmp.audienceSegments) ? cmp.audienceSegments : [];

  const reasonsSummary: string[] = [
    categories.length
      ? `Informasi di situs yang Anda lihat (kategori ${categories.join(', ')}).`
      : 'Informasi di situs yang Anda lihat.',
    countries.length && cmp.geoTargetingMode === 'include'
      ? `Informasi di Akun Shortlinku Advertiser Anda & target wilayah (${countries.join(', ')}).`
      : 'Informasi di Akun Shortlinku Advertiser Anda.',
    segments.length
      ? `Perkiraan Shortlinku Advertiser terkait minat Anda (${segments.join(', ')}).`
      : 'Perkiraan Shortlinku Advertiser terkait minat Anda.',
  ];

  return {
    campaignId: String(cmp.id || ''),
    campaignName: String(cmp.name || cmp.title || ''),
    title: String(cmp.title || cmp.name || 'Iklan Shortlinku'),
    description: String(cmp.description || ''),
    callToAction: String(cmp.callToAction || 'Pelajari Selengkapnya'),
    imageUrl: String(cmp.imageUrl || ''),
    destinationUrl: String(cmp.destinationUrl || ''),
    adType: String(cmp.adType || 'banner'),
    adStatus: String(cmp.status || 'active'),
    advertiserId: String(cmp.advertiserId || 'shortlinku'),
    advertiserName: String(cmp.advertiserName || 'Pengiklan Shortlinku'),
    advertiserUsername: String(cmp.advertiserUsername || ''),
    advertiserCountry: String(cmp.advertiserCountry || 'Indonesia'),
    advertiserVerified: Boolean(cmp.advertiserVerified),
    targeting: {
      geoTargetingMode: String(cmp.geoTargetingMode || 'all'),
      geoTargetCountries: countries,
      targetCategories: categories,
      targetDevices: devices,
      targetOS: osList,
      targetBrowsers: browsers,
      targetLanguages: langs,
      audienceSegments: segments,
      pricingModel: String(cmp.pricingModel || 'cpm'),
    },
    reasonsSummary,
  };
}

export async function fetchWhyThisAdDisclosure(
  campaignId: string
): Promise<AdPublicDisclosure | null> {
  const cleanId = String(campaignId || '').trim();
  if (!cleanId) return null;

  try {
    const resp = await fetch(`/api/public/why-this-ad/${encodeURIComponent(cleanId)}`);
    if (resp.ok) {
      const data = await resp.json();
      if (data?.disclosure) return data.disclosure as AdPublicDisclosure;
    }
  } catch {
    // fallback to Firestore directly
  }

  try {
    const cmpSnap = await getDoc(doc(db, 'ad_campaigns', cleanId));
    if (!cmpSnap.exists()) return null;
    const cmp = cmpSnap.data() as AdCampaign;
    let advPatch: Partial<AdCampaign> = {};
    if (cmp.advertiserId) {
      const pubSnap = await getDoc(doc(db, 'public_advertisers', cmp.advertiserId)).catch(
        () => null
      );
      if (pubSnap?.exists()) {
        const p = pubSnap.data() as {
          displayName?: string;
          username?: string;
          country?: string;
          identityVerified?: boolean;
        };
        advPatch = {
          advertiserName: p.displayName,
          advertiserUsername: p.username,
          advertiserCountry: p.country,
          advertiserVerified: Boolean(p.identityVerified),
        };
      }
    }
    return buildDisclosureFromCampaign({ ...cmp, ...advPatch });
  } catch {
    return null;
  }
}

export interface WhyThisAdContext {
  campaignId: string;
  returnTo: string;
  disclosure?: AdPublicDisclosure;
}

export function saveWhyThisAdContext(ctx: WhyThisAdContext): void {
  try {
    if (typeof window === 'undefined') return;
    window.sessionStorage.setItem(WHY_CONTEXT_STORAGE_KEY, JSON.stringify(ctx));
  } catch {
    // ignore storage errors
  }
}

export function getWhyThisAdContext(campaignId?: string): WhyThisAdContext | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.sessionStorage.getItem(WHY_CONTEXT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WhyThisAdContext;
    if (campaignId && parsed.campaignId !== campaignId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function buildWhyThisAdPath(campaignId: string, returnTo?: string): string {
  const safeReturn =
    returnTo ||
    (typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}`
      : '/');
  const params = new URLSearchParams({
    campaignId,
    returnTo: safeReturn,
  });
  return `/whythisad?${params.toString()}`;
}
