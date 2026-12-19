export type AdvertiserTab =
  | 'dashboard'
  | 'campaigns'
  | 'create'
  | 'analytics'
  | 'wallet'
  | 'topup'
  | 'transactions'
  | 'media'
  | 'audience'
  | 'profile'
  | 'settings'
  | 'notifications'
  | 'help'
  | 'not_found'
  // Legacy tab aliases retained for backwards compatibility with callers
  | 'reports'
  | 'traffic_quality'
  | 'conversion_tracking'
  | 'webhooks'
  | 'billing'
  | 'activity_log'
  | 'premium'
  | 'support'
  | 'account_settings';

export type AdvertiserSection =
  | 'dashboard'
  | 'campaigns'
  | 'create'
  | 'campaign_detail'
  | 'campaign_edit'
  | 'analytics'
  | 'wallet'
  | 'topup'
  | 'transactions'
  | 'media'
  | 'media_detail'
  | 'audience'
  | 'profile'
  | 'settings'
  | 'notifications'
  | 'help'
  | 'not_found';

export interface ParsedAdvertiserRoute {
  section: AdvertiserSection;
  activeNav: AdvertiserTab;
  subTab: string;
  entityId?: string;
  canonicalSubPath: string;
  isLegacyAlias: boolean;
  breadcrumbs: { label: string; subPath: string }[];
}

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{2,120}$/;

export function isValidAdvertiserEntityId(id?: string): boolean {
  if (!id) return false;
  return SAFE_ID_PATTERN.test(id.trim());
}

const LEGACY_SUBPATH_MAP: Record<string, string> = {
  'buat-kampanye': 'campaigns/create',
  kampanye: 'campaigns',
  'laporan-performa': 'analytics',
  reports: 'analytics',
  'traffic-quality': 'analytics/traffic',
  'conversion-tracking': 'analytics/conversions',
  'saldo-invoice': 'wallet',
  'top-up': 'wallet/top-up',
  billing: 'wallet',
  'log-aktivitas': 'settings/activity-log',
  'activity-log': 'settings/activity-log',
  webhooks: 'settings/webhooks',
  premium: 'settings/premium',
  notifikasi: 'notifications',
  'support-center': 'help',
  support: 'help',
  'pengaturan-akun': 'settings',
  'account-settings': 'settings',
};

export function normalizeLegacyAdvertiserSubPath(subPath?: string): {
  subPath: string;
  wasLegacy: boolean;
} {
  const clean = String(subPath || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
  if (!clean) return { subPath: '', wasLegacy: false };
  if (LEGACY_SUBPATH_MAP[clean]) {
    return { subPath: LEGACY_SUBPATH_MAP[clean], wasLegacy: true };
  }
  return { subPath: String(subPath || '').trim().replace(/^\/+|\/+$/g, ''), wasLegacy: false };
}

export function parseAdvertiserRoute(rawSubPath?: string): ParsedAdvertiserRoute {
  const rawClean = String(rawSubPath || '').trim().replace(/^\/+|\/+$/g, '');
  const { subPath, wasLegacy } = normalizeLegacyAdvertiserSubPath(rawClean);
  const parts = subPath ? subPath.split('/').filter(Boolean) : [];
  const head = (parts[0] || '').toLowerCase();
  const second = parts[1] || '';
  const third = (parts[2] || '').toLowerCase();

  // Dashboard root: /advertiser
  if (!head) {
    return {
      section: 'dashboard',
      activeNav: 'dashboard',
      subTab: '',
      canonicalSubPath: '',
      isLegacyAlias: wasLegacy,
      breadcrumbs: [{ label: 'Dashboard', subPath: '' }],
    };
  }

  // Campaigns
  if (head === 'campaigns') {
    if (!second) {
      return {
        section: 'campaigns',
        activeNav: 'campaigns',
        subTab: '',
        canonicalSubPath: 'campaigns',
        isLegacyAlias: wasLegacy,
        breadcrumbs: [
          { label: 'Dashboard', subPath: '' },
          { label: 'Campaign Saya', subPath: 'campaigns' },
        ],
      };
    }
    if (second.toLowerCase() === 'create' && !third) {
      return {
        section: 'create',
        activeNav: 'create',
        subTab: '',
        canonicalSubPath: 'campaigns/create',
        isLegacyAlias: wasLegacy,
        breadcrumbs: [
          { label: 'Dashboard', subPath: '' },
          { label: 'Campaign Saya', subPath: 'campaigns' },
          { label: 'Buat Campaign', subPath: 'campaigns/create' },
        ],
      };
    }
    if (isValidAdvertiserEntityId(second)) {
      if (!third) {
        return {
          section: 'campaign_detail',
          activeNav: 'campaigns',
          subTab: '',
          entityId: second,
          canonicalSubPath: `campaigns/${second}`,
          isLegacyAlias: wasLegacy,
          breadcrumbs: [
            { label: 'Dashboard', subPath: '' },
            { label: 'Campaign Saya', subPath: 'campaigns' },
            { label: 'Detail Campaign', subPath: `campaigns/${second}` },
          ],
        };
      }
      if (third === 'edit' && parts.length === 3) {
        return {
          section: 'campaign_edit',
          activeNav: 'campaigns',
          subTab: '',
          entityId: second,
          canonicalSubPath: `campaigns/${second}/edit`,
          isLegacyAlias: wasLegacy,
          breadcrumbs: [
            { label: 'Dashboard', subPath: '' },
            { label: 'Campaign Saya', subPath: 'campaigns' },
            { label: 'Edit Campaign', subPath: `campaigns/${second}/edit` },
          ],
        };
      }
    }
  }

  // Analytics hub
  if (head === 'analytics') {
    const subLower = second.toLowerCase();
    if (!subLower && parts.length === 1) {
      return {
        section: 'analytics',
        activeNav: 'analytics',
        subTab: 'overview',
        canonicalSubPath: 'analytics',
        isLegacyAlias: wasLegacy,
        breadcrumbs: [
          { label: 'Dashboard', subPath: '' },
          { label: 'Statistik & Analytics', subPath: 'analytics' },
        ],
      };
    }
    if ((subLower === 'campaigns' || subLower === 'traffic' || subLower === 'conversions') && parts.length === 2) {
      const label =
        subLower === 'campaigns'
          ? 'Performa Campaign'
          : subLower === 'traffic'
          ? 'Kualitas Trafik'
          : 'Tracking Konversi';
      return {
        section: 'analytics',
        activeNav: 'analytics',
        subTab: subLower,
        canonicalSubPath: `analytics/${subLower}`,
        isLegacyAlias: wasLegacy,
        breadcrumbs: [
          { label: 'Dashboard', subPath: '' },
          { label: 'Statistik & Analytics', subPath: 'analytics' },
          { label: label, subPath: `analytics/${subLower}` },
        ],
      };
    }
  }

  // Wallet & Transactions
  if (head === 'wallet') {
    if (!second) {
      return {
        section: 'wallet',
        activeNav: 'wallet',
        subTab: '',
        canonicalSubPath: 'wallet',
        isLegacyAlias: wasLegacy,
        breadcrumbs: [
          { label: 'Dashboard', subPath: '' },
          { label: 'Saldo & Wallet', subPath: 'wallet' },
        ],
      };
    }
    if (second.toLowerCase() === 'top-up' && parts.length === 2) {
      return {
        section: 'topup',
        activeNav: 'topup',
        subTab: '',
        canonicalSubPath: 'wallet/top-up',
        isLegacyAlias: wasLegacy,
        breadcrumbs: [
          { label: 'Dashboard', subPath: '' },
          { label: 'Saldo & Wallet', subPath: 'wallet' },
          { label: 'Top-Up Saldo', subPath: 'wallet/top-up' },
        ],
      };
    }
  }

  if (head === 'transactions' && parts.length === 1) {
    return {
      section: 'transactions',
      activeNav: 'transactions',
      subTab: '',
      canonicalSubPath: 'transactions',
      isLegacyAlias: wasLegacy,
      breadcrumbs: [
        { label: 'Dashboard', subPath: '' },
        { label: 'Riwayat Transaksi', subPath: 'transactions' },
      ],
    };
  }

  // Media Library
  if (head === 'media') {
    if (!second) {
      return {
        section: 'media',
        activeNav: 'media',
        subTab: '',
        canonicalSubPath: 'media',
        isLegacyAlias: wasLegacy,
        breadcrumbs: [
          { label: 'Dashboard', subPath: '' },
          { label: 'Media Library', subPath: 'media' },
        ],
      };
    }
    if (isValidAdvertiserEntityId(second) && parts.length === 2) {
      return {
        section: 'media_detail',
        activeNav: 'media',
        subTab: '',
        entityId: second,
        canonicalSubPath: `media/${second}`,
        isLegacyAlias: wasLegacy,
        breadcrumbs: [
          { label: 'Dashboard', subPath: '' },
          { label: 'Media Library', subPath: 'media' },
          { label: 'Detail Media', subPath: `media/${second}` },
        ],
      };
    }
  }

  // Audience
  if (head === 'audience' && parts.length === 1) {
    return {
      section: 'audience',
      activeNav: 'audience',
      subTab: '',
      canonicalSubPath: 'audience',
      isLegacyAlias: wasLegacy,
      breadcrumbs: [
        { label: 'Dashboard', subPath: '' },
        { label: 'Target Audiens', subPath: 'audience' },
      ],
    };
  }

  // Profile
  if (head === 'profile' && parts.length === 1) {
    return {
      section: 'profile',
      activeNav: 'profile',
      subTab: '',
      canonicalSubPath: 'profile',
      isLegacyAlias: wasLegacy,
      breadcrumbs: [
        { label: 'Dashboard', subPath: '' },
        { label: 'Profil', subPath: 'profile' },
      ],
    };
  }

  // Settings hub (includes existing Webhooks, Premium, Activity Log)
  if (head === 'settings') {
    const subLower = second.toLowerCase();
    if (!subLower && parts.length === 1) {
      return {
        section: 'settings',
        activeNav: 'settings',
        subTab: 'general',
        canonicalSubPath: 'settings',
        isLegacyAlias: wasLegacy,
        breadcrumbs: [
          { label: 'Dashboard', subPath: '' },
          { label: 'Pengaturan', subPath: 'settings' },
        ],
      };
    }
    if ((subLower === 'webhooks' || subLower === 'premium' || subLower === 'activity-log') && parts.length === 2) {
      const label =
        subLower === 'webhooks'
          ? 'Webhooks'
          : subLower === 'premium'
          ? 'Premium'
          : 'Log Aktivitas';
      return {
        section: 'settings',
        activeNav: 'settings',
        subTab: subLower,
        canonicalSubPath: `settings/${subLower}`,
        isLegacyAlias: wasLegacy,
        breadcrumbs: [
          { label: 'Dashboard', subPath: '' },
          { label: 'Pengaturan', subPath: 'settings' },
          { label, subPath: `settings/${subLower}` },
        ],
      };
    }
  }

  // Notifications
  if (head === 'notifications' && parts.length === 1) {
    return {
      section: 'notifications',
      activeNav: 'notifications',
      subTab: '',
      canonicalSubPath: 'notifications',
      isLegacyAlias: wasLegacy,
      breadcrumbs: [
        { label: 'Dashboard', subPath: '' },
        { label: 'Notifikasi', subPath: 'notifications' },
      ],
    };
  }

  // Help Center
  if (head === 'help') {
    const subLower = second.toLowerCase();
    if (!subLower && parts.length === 1) {
      return {
        section: 'help',
        activeNav: 'help',
        subTab: 'guides',
        canonicalSubPath: 'help',
        isLegacyAlias: wasLegacy,
        breadcrumbs: [
          { label: 'Dashboard', subPath: '' },
          { label: 'Bantuan', subPath: 'help' },
        ],
      };
    }
    if (subLower === 'tickets' && parts.length === 2) {
      return {
        section: 'help',
        activeNav: 'help',
        subTab: 'tickets',
        canonicalSubPath: 'help/tickets',
        isLegacyAlias: wasLegacy,
        breadcrumbs: [
          { label: 'Dashboard', subPath: '' },
          { label: 'Bantuan', subPath: 'help' },
          { label: 'Tiket Dukungan', subPath: 'help/tickets' },
        ],
      };
    }
  }

  return {
    section: 'not_found',
    activeNav: 'not_found',
    subTab: '',
    canonicalSubPath: rawClean,
    isLegacyAlias: false,
    breadcrumbs: [
      { label: 'Dashboard', subPath: '' },
      { label: 'Halaman Tidak Ditemukan', subPath: rawClean },
    ],
  };
}

export const ADVERTISER_TAB_SUBPATHS: Record<AdvertiserTab, string> = {
  dashboard: '',
  campaigns: 'campaigns',
  create: 'campaigns/create',
  analytics: 'analytics',
  wallet: 'wallet',
  topup: 'wallet/top-up',
  transactions: 'transactions',
  media: 'media',
  audience: 'audience',
  profile: 'profile',
  settings: 'settings',
  notifications: 'notifications',
  help: 'help',
  not_found: 'not-found',
  // Legacy tab compatibility mapping
  reports: 'analytics',
  traffic_quality: 'analytics/traffic',
  conversion_tracking: 'analytics/conversions',
  webhooks: 'settings/webhooks',
  billing: 'wallet',
  activity_log: 'settings/activity-log',
  premium: 'settings/premium',
  support: 'help',
  account_settings: 'settings',
};

export function resolveAdvertiserTabFromSubPath(subPath?: string): AdvertiserTab {
  return parseAdvertiserRoute(subPath).activeNav;
}

export function getAdvertiserTabFullPath(tab: AdvertiserTab): string {
  const sub = ADVERTISER_TAB_SUBPATHS[tab];
  return sub ? `/advertiser/${sub}` : '/advertiser';
}
