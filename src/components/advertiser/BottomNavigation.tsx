import React from 'react';
import {
  ChartNoAxesCombined,
  House,
  Plus,
  UserRound,
  Wallet,
} from 'lucide-react';
import {
  AdvertiserTab,
  getAdvertiserTabFullPath,
} from '../../lib/advertiserRoutes';

export interface AdvertiserBottomNavItem {
  tab: AdvertiserTab;
  label: string;
  route: string;
  icon: React.ComponentType<{ className?: string }>;
  isCenter?: boolean;
}

const ADVERTISER_BOTTOM_NAV_ITEMS: AdvertiserBottomNavItem[] = [
  {
    tab: 'campaigns',
    label: 'Beranda',
    route: getAdvertiserTabFullPath('campaigns'),
    icon: House,
  },
  {
    tab: 'reports',
    label: 'Laporan Performa',
    route: getAdvertiserTabFullPath('reports'),
    icon: ChartNoAxesCombined,
  },
  {
    tab: 'create',
    label: 'Buat Kampanye',
    route: getAdvertiserTabFullPath('create'),
    icon: Plus,
    isCenter: true,
  },
  {
    tab: 'billing',
    label: 'Saldo & Invoice',
    route: getAdvertiserTabFullPath('billing'),
    icon: Wallet,
  },
  {
    tab: 'account_settings',
    label: 'Pengaturan Akun',
    route: getAdvertiserTabFullPath('account_settings'),
    icon: UserRound,
  },
];

interface BottomNavigationProps {
  activeTab: AdvertiserTab;
  onNavigateTab: (tab: AdvertiserTab) => void;
}

export function BottomNavigation({
  activeTab,
  onNavigateTab,
}: BottomNavigationProps) {
  const handleItemClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    tab: AdvertiserTab
  ) => {
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      onNavigateTab(tab);
    }
  };

  return (
    <nav
      aria-label="Navigasi Bawah Mobile Advertiser"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bottom-nav-shell bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/90 dark:border-slate-800 rounded-t-2xl shadow-[0_-8px_28px_rgba(15,23,42,0.08)] dark:shadow-[0_-8px_28px_rgba(0,0,0,0.45)] pb-[max(0.55rem,env(safe-area-inset-bottom))] overscroll-contain"
    >
      <div className="max-w-xl mx-auto px-1.5 sm:px-3 pt-1.5 grid grid-cols-5 items-end">
        {ADVERTISER_BOTTOM_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.tab;

          if (item.isCenter) {
            return (
              <a
                key={item.tab}
                href={item.route}
                onClick={(e) => handleItemClick(e, item.tab)}
                aria-current={active ? 'page' : undefined}
                aria-label={item.label}
                className="flex flex-col items-center justify-end -mt-6 pb-0.5 min-w-0 group cursor-pointer touch-manipulation select-none"
              >
                <span
                  className={`w-14 h-14 rounded-full bg-gradient-to-tr from-[#1769FF] via-[#2979FF] to-[#0E56D8] text-white flex items-center justify-center shadow-[0_10px_24px_rgba(23,105,255,0.42)] ring-4 ring-white dark:ring-slate-900 transition-all duration-200 group-active:scale-95 ${
                    active ? 'scale-105 shadow-[0_12px_28px_rgba(23,105,255,0.55)]' : ''
                  }`}
                >
                  <Icon className="w-6 h-6 stroke-[2.5]" />
                </span>
                <span
                  className={`mt-1 text-[9px] min-[390px]:text-[9.5px] sm:text-[10.5px] leading-none tracking-[-0.02em] whitespace-nowrap transition-colors ${
                    active
                      ? 'font-bold text-[#1769FF] dark:text-[#60A5FA]'
                      : 'font-semibold text-[#1769FF] dark:text-[#60A5FA]'
                  }`}
                >
                  {item.label}
                </span>
              </a>
            );
          }

          return (
            <a
              key={item.tab}
              href={item.route}
              onClick={(e) => handleItemClick(e, item.tab)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 py-1.5 px-0.5 min-w-0 cursor-pointer touch-manipulation select-none transition-colors duration-150 ${
                active
                  ? 'text-[#1769FF] dark:text-[#60A5FA]'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span
                className={`inline-flex items-center justify-center rounded-xl px-2.5 py-0.5 transition-colors duration-150 ${
                  active ? 'bg-[#1769FF]/10 dark:bg-[#1769FF]/20' : 'bg-transparent'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
              </span>
              <span
                className={`text-[9px] min-[390px]:text-[9.5px] sm:text-[10.5px] leading-none tracking-[-0.02em] whitespace-nowrap max-w-full truncate ${
                  active ? 'font-bold' : 'font-medium'
                }`}
              >
                {item.label}
              </span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}
