import React from 'react';
import { Home, Link2, Plus, User, Wallet } from 'lucide-react';

export type MobileNavItemKey = 'home' | 'links' | 'create' | 'earnings' | 'account';

interface MobileBottomNavProps {
  activeKey: MobileNavItemKey;
  onSelect: (key: MobileNavItemKey) => void;
}

export function MobileBottomNav({ activeKey, onSelect }: MobileBottomNavProps) {
  const renderTab = (
    key: Exclude<MobileNavItemKey, 'create'>,
    label: string,
    Icon: React.ComponentType<{ className?: string }>
  ) => {
    const active = activeKey === key;
    return (
      <button
        type="button"
        onClick={() => onSelect(key)}
        aria-current={active ? 'page' : undefined}
        className={`flex flex-col items-center justify-center gap-0.5 flex-1 py-1.5 min-w-0 cursor-pointer touch-manipulation select-none transition-colors ${
          active
            ? 'text-blue-500 dark:text-blue-400'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
        }`}
      >
        <Icon className="w-5 h-5 shrink-0" />
        <span className={`text-[10px] leading-tight truncate ${active ? 'font-bold' : 'font-medium'}`}>
          {label}
        </span>
      </button>
    );
  };

  return (
    <nav
      aria-label="Navigasi Bawah Mobile"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bottom-nav-shell bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 rounded-t-2xl shadow-[0_-8px_28px_rgba(15,23,42,0.08)] dark:shadow-[0_-8px_28px_rgba(0,0,0,0.45)] pb-[max(0.5rem,env(safe-area-inset-bottom))] overscroll-contain"
    >
      <div className="max-w-lg mx-auto px-2 pt-1.5 flex items-end justify-between relative">
        {renderTab('home', 'Home', Home)}
        {renderTab('links', 'My Links', Link2)}

        <div className="flex flex-col items-center justify-end flex-1 -mt-6">
          <button
            type="button"
            onClick={() => onSelect('create')}
            aria-label="Create Link atau Kampanye"
            className="w-13 h-13 rounded-full bg-gradient-to-tr from-blue-600 via-blue-500 to-violet-600 text-white flex items-center justify-center shadow-[0_8px_20px_rgba(37,99,235,0.45)] ring-4 ring-white dark:ring-slate-900 active:scale-95 transition-transform cursor-pointer touch-manipulation"
          >
            <Plus className="w-6 h-6 stroke-[2.5]" />
          </button>
          <span
            className={`text-[10px] mt-1 leading-tight ${
              activeKey === 'create'
                ? 'font-bold text-blue-600 dark:text-blue-400'
                : 'font-semibold text-slate-600 dark:text-slate-300'
            }`}
          >
            Create
          </span>
        </div>

        {renderTab('earnings', 'Earnings', Wallet)}
        {renderTab('account', 'Account', User)}
      </div>
    </nav>
  );
}
