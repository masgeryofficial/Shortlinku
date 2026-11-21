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
  create_link: 'create-short',
  direct_links: 'direct-link',
  my_links: 'my-links',
  my_websites: 'my-websites',
  website_integration: 'website-integration',
  ad_units: 'ad-units',
  adsense: 'adsense-settings',
  analytics: 'analytics',
  reports: 'reports',
  earnings: 'earnings',
  payment_history: 'payment-history',
  withdrawals: 'withdraw-funds',
  referrals: 'refferal-program',
  fraud_appeals: 'fraud-appeals',
  premium: 'premium',
  api: 'api-management',
  notifications: 'notification',
  settings: 'pengaturan-akun',
  identity_verification: 'permintaan-verifikasi-identitas',
  support: 'support-center',
  help_center: 'pusat-bantuan',
};

const SUBPATH_TO_TAB: Record<string, PubTab> = {
  '': 'dashboard',
  'create-short': 'create_link',
  'direct-link': 'direct_links',
  'my-links': 'my_links',
  'my-websites': 'my_websites',
  'website-integration': 'website_integration',
  'ad-units': 'ad_units',
  'adsense-settings': 'adsense',
  analytics: 'analytics',
  reports: 'reports',
  earnings: 'earnings',
  'payment-history': 'payment_history',
  'withdraw-funds': 'withdrawals',
  'refferal-program': 'referrals',
  'referral-program': 'referrals',
  'fraud-appeals': 'fraud_appeals',
  premium: 'premium',
  'api-management': 'api',
  notification: 'notifications',
  notifications: 'notifications',
  'pengaturan-akun': 'settings',
  'permintaan-verifikasi-identitas': 'identity_verification',
  'support-center': 'support',
  'pusat-bantuan': 'help_center',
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
  return sub ? `/dashboard/${sub}` : '/dashboard';
}
