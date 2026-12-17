export type PubTab =
  | 'dashboard'
  | 'overview'
  | 'events'
  | 'create_link'
  | 'direct_links'
  | 'my_links'
  | 'my_websites'
  | 'website_integration'
  | 'ad_units'
  | 'adsense'
  | 'analytics'
  | 'reports'
  | 'earnings'
  | 'payment_history'
  | 'withdrawals'
  | 'referrals'
  | 'fraud_appeals'
  | 'traffic_quality'
  | 'premium'
  | 'api'
  | 'notifications'
  | 'settings'
  | 'identity_verification'
  | 'support'
  | 'help_center';

export const PUBLISHER_TAB_SUBPATHS: Record<PubTab, string> = {
  dashboard: '',
  overview: 'overview',
  events: 'events',
  create_link: 'create-short-link/create',
  direct_links: 'create-short-link/direct-link',
  my_links: 'create-short-link/my-links',
  my_websites: 'my-websites',
  ad_units: 'my-websites/ad-units',
  website_integration: 'my-websites/website-integration',
  adsense: 'my-websites/ad-slots',
  analytics: 'analytics/',
  reports: 'analytics/performance-report',
  earnings: 'earning',
  payment_history: 'earning/payment-history',
  withdrawals: 'earning/withdraw-funds',
  fraud_appeals: 'traffic-compliance',
  traffic_quality: 'traffic-quality',
  api: 'traffic-compliance/api-management',
  referrals: 'referral-program',
  premium: 'premium',
  notifications: 'notification',
  settings: 'account-settings',
  identity_verification: 'account-settings/identity-verification',
  support: 'support-center',
  help_center: 'pusat-bantuan',
};

const SUBPATH_TO_TAB: Record<string, PubTab> = {
  '': 'dashboard',
  // Exact canonical /publisher/... hierarchy
  overview: 'overview',
  ringkasan: 'overview',
  events: 'events',
  event: 'events',
  'create-short-link': 'my_links',
  'create-short-link/create': 'create_link',
  'create-short-link/direct-link': 'direct_links',
  'create-short-link/my-links': 'my_links',
  'my-websites': 'my_websites',
  'my-website': 'my_websites',
  'create-websites': 'my_websites',
  'my-websites/ad-units': 'ad_units',
  'my-websites/website-integration': 'website_integration',
  'my-websites/ad-slots': 'adsense',
  analytics: 'analytics',
  'analytics/performance-report': 'reports',
  earning: 'earnings',
  'earning/payment-history': 'payment_history',
  'earning/withdraw-funds': 'withdrawals',
  'traffic-compliance': 'fraud_appeals',
  'traffic-quality': 'traffic_quality',
  'traffic-compliance/api-management': 'api',
  'referral-program': 'referrals',
  premium: 'premium',
  notification: 'notifications',
  notifications: 'notifications',
  'account-settings': 'settings',
  'account-settings/identity-verification': 'identity_verification',
  'support-center': 'support',
  'pusat-bantuan': 'help_center',

  // Legacy /dashboard/... & previous subpath aliases preserved for backward compatibility
  earnings: 'earnings',
  'earnings/payment-history': 'payment_history',
  'earnings/withdraw-funds': 'withdrawals',
  'traffic-banding': 'fraud_appeals',
  'traffic-banding/api-management': 'api',
  'create-short': 'create_link',
  'direct-link': 'direct_links',
  'my-links': 'my_links',
  'website-integration': 'website_integration',
  'ad-units': 'ad_units',
  'adsense-settings': 'adsense',
  reports: 'reports',
  'performance-report': 'reports',
  'payment-history': 'payment_history',
  'withdraw-funds': 'withdrawals',
  'refferal-program': 'referrals',
  'fraud-appeals': 'fraud_appeals',
  'api-management': 'api',
  'pengaturan-akun': 'settings',
  'permintaan-verifikasi-identitas': 'identity_verification',
};

export function resolvePublisherTabFromSubPath(subPath?: string): PubTab {
  const clean = String(subPath || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
  return SUBPATH_TO_TAB[clean] || 'dashboard';
}

export function getPublisherTabFullPath(tab: PubTab): string {
  const sub = PUBLISHER_TAB_SUBPATHS[tab];
  if (!sub) return '/publisher';
  return `/publisher/${sub.replace(/^\/+/, '')}`;
}
