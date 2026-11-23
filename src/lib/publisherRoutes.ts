export type PubTab =
  | 'dashboard'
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
  | 'premium'
  | 'api'
  | 'notifications'
  | 'settings'
  | 'identity_verification'
  | 'support'
  | 'help_center';

export const PUBLISHER_TAB_SUBPATHS: Record<PubTab, string> = {
  dashboard: '',
  create_link: 'create-short-link/create',
  direct_links: 'create-short-link/direct-link',
  my_links: 'create-short-link/my-links',
  my_websites: 'my-websites',
  ad_units: 'my-websites/ad-units',
  website_integration: 'my-websites/website-integration',
  adsense: 'my-websites/ad-slots',
  analytics: 'analytics',
  reports: 'analytics/performance-report',
  earnings: 'earnings',
  payment_history: 'earnings/payment-history',
  withdrawals: 'earnings/withdraw-funds',
  fraud_appeals: 'traffic-banding',
  api: 'traffic-banding/api-management',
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
  'create-short-link': 'my_links',
  'create-short-link/create': 'create_link',
  'create-short-link/direct-link': 'direct_links',
  'create-short-link/my-links': 'my_links',
  'my-websites': 'my_websites',
  'my-websites/ad-units': 'ad_units',
  'my-websites/website-integration': 'website_integration',
  'my-websites/ad-slots': 'adsense',
  analytics: 'analytics',
  'analytics/performance-report': 'reports',
  earnings: 'earnings',
  'earnings/payment-history': 'payment_history',
  'earnings/withdraw-funds': 'withdrawals',
  'traffic-banding': 'fraud_appeals',
  'traffic-banding/api-management': 'api',
  'referral-program': 'referrals',
  premium: 'premium',
  notification: 'notifications',
  notifications: 'notifications',
  'account-settings': 'settings',
  'account-settings/identity-verification': 'identity_verification',
  'support-center': 'support',
  'pusat-bantuan': 'help_center',

  // Legacy /dashboard/... aliases preserved for backward compatibility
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
  return sub ? `/publisher/${sub}` : '/publisher';
}
