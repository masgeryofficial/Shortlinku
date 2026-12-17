export type AdvertiserTab =
  | 'campaigns'
  | 'create'
  | 'reports'
  | 'traffic_quality'
  | 'conversion_tracking'
  | 'webhooks'
  | 'billing'
  | 'activity_log'
  | 'notifications'
  | 'premium'
  | 'support'
  | 'account_settings';

export const ADVERTISER_TAB_SUBPATHS: Record<AdvertiserTab, string> = {
  campaigns: '',
  create: 'buat-kampanye',
  reports: 'laporan-performa',
  traffic_quality: 'traffic-quality',
  conversion_tracking: 'conversion-tracking',
  webhooks: 'webhooks',
  billing: 'saldo-invoice',
  activity_log: 'log-aktivitas',
  notifications: 'notifikasi',
  premium: 'premium',
  support: 'support-center',
  account_settings: 'pengaturan-akun',
};

const SUBPATH_TO_ADVERTISER_TAB: Record<string, AdvertiserTab> = {
  '': 'campaigns',
  'buat-kampanye': 'create',
  'laporan-performa': 'reports',
  reports: 'reports',
  'traffic-quality': 'traffic_quality',
  'conversion-tracking': 'conversion_tracking',
  webhooks: 'webhooks',
  'saldo-invoice': 'billing',
  'log-aktivitas': 'activity_log',
  'activity-log': 'activity_log',
  notifikasi: 'notifications',
  notifications: 'notifications',
  premium: 'premium',
  'support-center': 'support',
  'pengaturan-akun': 'account_settings',
};

export function resolveAdvertiserTabFromSubPath(subPath?: string): AdvertiserTab {
  const clean = String(subPath || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
  return SUBPATH_TO_ADVERTISER_TAB[clean] || 'campaigns';
}

export function getAdvertiserTabFullPath(tab: AdvertiserTab): string {
  const sub = ADVERTISER_TAB_SUBPATHS[tab];
  return sub ? `/advertiser/dashboard/${sub}` : '/advertiser/dashboard';
}
