import { auth } from './firebase';
import type {
  EventAdminStatus,
  EventRankPrize,
  EventTargetType,
  EventType,
  NotificationItem,
  NotificationTargetGroup,
  PublisherEvent,
} from '../types';

export interface PublisherReferralSummary {
  referralCode: string;
  commissionPct: number;
  referredCount: number;
  referralEarningsUsd: number;
}

export type ReferredUserStatus = 'active' | 'pending' | 'suspended' | 'banned' | 'inactive';

export interface ReferredUserListItem {
  no: number;
  uid: string;
  username: string;
  joinedAt: string;
  status: ReferredUserStatus;
  bonusUsd: number;
}

export interface PublisherReferralsResponse {
  ok: boolean;
  summary: {
    referralCode: string;
    commissionPct: number;
    officialOrigin: string;
    referralLink: string;
    totalReferrals: number;
    totalBonusUsd: number;
  };
  pagination: {
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
  };
  items: ReferredUserListItem[];
}

export interface SaveAdminEventPayload {
  title: string;
  description: string;
  bannerUrl?: string;
  eventType: EventType;
  rewardSummary: string;
  cpmBoosterValue?: string;
  cpmBoosterRules?: string;
  rankPrizes?: EventRankPrize[];
  startAt: string;
  endAt: string;
  status: EventAdminStatus;
  targetType: EventTargetType;
  targetUids?: string[];
  terms?: string;
  additionalInfo?: string;
  sendNotification?: boolean;
  notificationTitle?: string;
  notificationMessage?: string;
}

export interface SaveAdminNotificationPayload {
  title: string;
  message: string;
  type: 'announcement' | 'maintenance' | 'payment' | 'withdrawal' | 'campaign' | 'warning' | 'system';
  targetGroup: NotificationTargetGroup;
  targetUids?: string[];
  userId?: string;
  roleContext?: 'publisher' | 'advertiser' | 'both';
  eventId?: string;
  targetTab?: string;
  status?: 'active' | 'draft' | 'archived';
}

async function buildAuthHeaders(adminToken?: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (adminToken) {
    headers['x-admin-token'] = adminToken;
  }
  const user = auth.currentUser;
  if (user) {
    try {
      const token = await user.getIdToken();
      if (token) headers['Authorization'] = `Bearer ${token}`;
    } catch {
      // Fall back to adminToken if present
    }
  }
  return headers;
}

export async function fetchPublisherEventsAndReferral(): Promise<{
  events: PublisherEvent[];
  referralSummary: PublisherReferralSummary | null;
}> {
  const headers = await buildAuthHeaders();
  if (!headers.Authorization) {
    return { events: [], referralSummary: null };
  }
  const resp = await fetch('/api/publisher/events', {
    headers,
    cache: 'no-store',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal memuat daftar event Publisher.');
  }
  return {
    events: Array.isArray(data?.events) ? (data.events as PublisherEvent[]) : [],
    referralSummary: data?.referralSummary || null,
  };
}

export async function fetchPublisherReferrals(
  page = 1,
  pageSize = 10
): Promise<PublisherReferralsResponse> {
  const headers = await buildAuthHeaders();
  if (!headers.Authorization) {
    throw new Error('Sesi autentikasi Publisher tidak ditemukan.');
  }
  const params = new URLSearchParams({
    page: String(Math.max(1, page)),
    pageSize: String(Math.min(50, Math.max(1, pageSize))),
  });
  const resp = await fetch(`/api/publisher/referrals?${params.toString()}`, {
    headers,
    cache: 'no-store',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal memuat data Program Referral.');
  }
  return data as PublisherReferralsResponse;
}

export async function fetchAdminEvents(adminToken?: string): Promise<PublisherEvent[]> {
  const headers = await buildAuthHeaders(adminToken);
  const resp = await fetch('/api/admin/events', {
    headers,
    cache: 'no-store',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal memuat daftar event.');
  }
  return Array.isArray(data?.events) ? (data.events as PublisherEvent[]) : [];
}

export async function createAdminEvent(
  payload: SaveAdminEventPayload,
  adminToken?: string
): Promise<PublisherEvent> {
  const headers = await buildAuthHeaders(adminToken);
  const resp = await fetch('/api/admin/events', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.event) {
    throw new Error(data?.error || 'Gagal membuat event baru.');
  }
  return data.event as PublisherEvent;
}

export async function updateAdminEvent(
  id: string,
  payload: Partial<SaveAdminEventPayload>,
  adminToken?: string
): Promise<PublisherEvent> {
  const headers = await buildAuthHeaders(adminToken);
  const resp = await fetch(`/api/admin/events/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.event) {
    throw new Error(data?.error || 'Gagal memperbarui event.');
  }
  return data.event as PublisherEvent;
}

export async function deleteAdminEvent(id: string, adminToken?: string): Promise<void> {
  const headers = await buildAuthHeaders(adminToken);
  const resp = await fetch(`/api/admin/events/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal menghapus event.');
  }
}

export async function fetchAdminNotifications(adminToken?: string): Promise<NotificationItem[]> {
  const headers = await buildAuthHeaders(adminToken);
  const resp = await fetch('/api/admin/notifications', {
    headers,
    cache: 'no-store',
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal memuat daftar notifikasi admin.');
  }
  return Array.isArray(data?.notifications) ? (data.notifications as NotificationItem[]) : [];
}

export async function createAdminNotification(
  payload: SaveAdminNotificationPayload,
  adminToken?: string
): Promise<NotificationItem> {
  const headers = await buildAuthHeaders(adminToken);
  const resp = await fetch('/api/admin/notifications', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.notification) {
    throw new Error(data?.error || 'Gagal membuat notifikasi.');
  }
  return data.notification as NotificationItem;
}

export async function updateAdminNotification(
  id: string,
  payload: Partial<SaveAdminNotificationPayload>,
  adminToken?: string
): Promise<NotificationItem> {
  const headers = await buildAuthHeaders(adminToken);
  const resp = await fetch(`/api/admin/notifications/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.notification) {
    throw new Error(data?.error || 'Gagal memperbarui notifikasi.');
  }
  return data.notification as NotificationItem;
}

export async function deleteAdminNotification(id: string, adminToken?: string): Promise<void> {
  const headers = await buildAuthHeaders(adminToken);
  const resp = await fetch(`/api/admin/notifications/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || 'Gagal menghapus notifikasi.');
  }
}
