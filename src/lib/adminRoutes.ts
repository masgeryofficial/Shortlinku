export type AdminTab =
  | 'overview'
  | 'users'
  | 'publishers'
  | 'advertisers'
  | 'links'
  | 'ads'
  | 'direct_link_ads'
  | 'ad_traffic_health'
  | 'fraud_detection'
  | 'anti_fraud_center'
  | 'ad_reports'
  | 'cpm'
  | 'finance_ledger'
  | 'withdrawals'
  | 'websites'
  | 'fraud_appeals'
  | 'account_appeals'
  | 'rbac_premium'
  | 'analytics'
  | 'notifications'
  | 'events'
  | 'articles'
  | 'help_center'
  | 'website_settings'
  | 'profile_settings'
  | 'identity_verifications'
  | 'theme_editor'
  | 'system'
  | 'database_management';

export const ADMIN_TAB_SUBPATHS: Record<AdminTab, string> = {
  overview: '',
  users: 'user-management',
  publishers: 'publisher-management',
  advertisers: 'advertiser-management',
  links: 'shortlinks',
  ads: 'ads-management',
  direct_link_ads: 'direct-link-ads',
  ad_traffic_health: 'ad-traffic',
  fraud_detection: 'fraud-detection',
  anti_fraud_center: 'anti-fraud-center',
  ad_reports: 'ad-reports',
  cpm: 'cpm-revenue',
  finance_ledger: 'finance',
  withdrawals: 'withdrawal',
  websites: 'websites',
  fraud_appeals: 'fraud-monitor',
  account_appeals: 'banding-akun',
  rbac_premium: 'paket-premium',
  analytics: 'analytics-reports',
  notifications: 'notification',
  events: 'event',
  articles: 'artikel-management',
  help_center: 'help-center',
  website_settings: 'settings',
  profile_settings: 'profile-settings',
  identity_verifications: 'verifikasi-identitas',
  theme_editor: 'theme-editor',
  system: 'sistem-logs',
  database_management: 'database-management',
};

const SUBPATH_TO_ADMIN_TAB: Record<string, AdminTab> = {
  '': 'overview',
  dashboard: 'overview',
  overview: 'overview',
  'user-management': 'users',
  users: 'users',
  'publisher-management': 'publishers',
  publishers: 'publishers',
  'advertiser-management': 'advertisers',
  advertisers: 'advertisers',
  shortlinks: 'links',
  links: 'links',
  'ads-management': 'ads',
  ads: 'ads',
  'direct-link-ads': 'direct_link_ads',
  'direct-link-ad-slots': 'direct_link_ads',
  'ad-traffic': 'ad_traffic_health',
  'ad-traffic-health': 'ad_traffic_health',
  'fraud-detection': 'fraud_detection',
  'anti-fraud-center': 'anti_fraud_center',
  'anti-fraud': 'anti_fraud_center',
  'ad-reports': 'ad_reports',
  'ad_reports': 'ad_reports',
  'cpm-revenue': 'cpm',
  cpm: 'cpm',
  finance: 'finance_ledger',
  'finance-ledger': 'finance_ledger',
  withdrawal: 'withdrawals',
  withdrawals: 'withdrawals',
  websites: 'websites',
  'fraud-monitor': 'fraud_appeals',
  'fraud-appeals': 'fraud_appeals',
  'banding-akun': 'account_appeals',
  'account-appeals': 'account_appeals',
  'paket-premium': 'rbac_premium',
  'rbac-premium': 'rbac_premium',
  'analytics-reports': 'analytics',
  analytics: 'analytics',
  notification: 'notifications',
  notifications: 'notifications',
  event: 'events',
  events: 'events',
  'artikel-management': 'articles',
  articles: 'articles',
  'help-center': 'help_center',
  settings: 'website_settings',
  'website-settings': 'website_settings',
  'profile-settings': 'profile_settings',
  'verifikasi-identitas': 'identity_verifications',
  'identity-verifications': 'identity_verifications',
  'theme-editor': 'theme_editor',
  'sistem-logs': 'system',
  system: 'system',
  'database-management': 'database_management',
  'database-management-center': 'database_management',
  'database_management': 'database_management',
  database: 'database_management',
};

export function resolveAdminTabFromSubPath(subPath?: string): AdminTab {
  const clean = String(subPath || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
  return SUBPATH_TO_ADMIN_TAB[clean] || 'overview';
}

export function getAdminTabFullPath(tab: AdminTab): string {
  const sub = ADMIN_TAB_SUBPATHS[tab];
  return sub ? `/admin/dashboard/${sub}` : '/admin/dashboard';
}
