import { auth } from './firebase';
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

export interface LocalBlockedAdRecord {
  campaignId: string;
  advertiserId?: string;
  reason?: string;
  sourcePath?: string;
  createdAt: string;
}

let memoryBlockedAdIds: string[] = [];
let memoryBlockedAdMeta: LocalBlockedAdRecord[] = [];
let memoryWhyThisAdContext: WhyThisAdContext | null = null;

export function getLocalBlockedAdIds(): string[] {
  return [...memoryBlockedAdIds];
}

export function getLocalBlockedAdMeta(): LocalBlockedAdRecord[] {
  return [...memoryBlockedAdMeta];
}

export function addLocalBlockedAd(record: LocalBlockedAdRecord): string[] {
  const cleanId = String(record.campaignId || '').trim();
  if (!cleanId) return getLocalBlockedAdIds();
  memoryBlockedAdIds = Array.from(new Set([...memoryBlockedAdIds, cleanId]));
  memoryBlockedAdMeta = [
    { ...record, campaignId: cleanId },
    ...memoryBlockedAdMeta.filter((m) => m.campaignId !== cleanId),
  ].slice(0, 200);
  return getLocalBlockedAdIds();
}

export function mergeBlockedIdsIntoLocal(ids: string[]): string[] {
  memoryBlockedAdIds = Array.from(
    new Set([...memoryBlockedAdIds, ...ids.map((x) => String(x || '').trim()).filter(Boolean)])
  );
  return getLocalBlockedAdIds();
}

export async function fetchUserBlockedAdIds(uid?: string): Promise<string[]> {
  const merged = new Set<string>(memoryBlockedAdIds);
  const targetUid = uid || auth.currentUser?.uid;
  if (!targetUid) return Array.from(merged);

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
  const payloadItems: LocalBlockedAdRecord[] = memoryBlockedAdIds.map((cid) => {
    const meta = memoryBlockedAdMeta.find((m) => m.campaignId === cid);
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
    // fall back to server GET below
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
    // non-fatal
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
    // ignore network error
  }

  return null;
}

export interface WhyThisAdContext {
  campaignId: string;
  returnTo: string;
  disclosure?: AdPublicDisclosure;
}

export function saveWhyThisAdContext(ctx: WhyThisAdContext): void {
  memoryWhyThisAdContext = ctx;
}

export function getWhyThisAdContext(campaignId?: string): WhyThisAdContext | null {
  if (!memoryWhyThisAdContext) return null;
  if (campaignId && memoryWhyThisAdContext.campaignId !== campaignId) return null;
  return memoryWhyThisAdContext;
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
