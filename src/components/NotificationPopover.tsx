import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  Bell,
  CheckCheck,
  DollarSign,
  Megaphone,
  Settings,
  ShieldCheck,
  Sparkles,
  Wallet,
  Wrench,
} from 'lucide-react';
import { NotificationItem } from '../types';
import { formatUserDateTime } from '../lib/dateFormat';

export interface NotificationPopoverProps {
  roleContext: 'publisher' | 'advertiser';
  notifications: NotificationItem[];
  unreadCount: number;
  dateTimePrefs?: {
    timezone?: string;
    preferredDateFormat?: 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD' | 'DD MMM YYYY';
    preferredTimeFormat?: '24h' | '12h';
  };
  open?: boolean;
  onOpenChange?: (nextOpen: boolean) => void;
  onMarkOneRead: (item: NotificationItem) => void | Promise<void>;
  onMarkAllRead: () => void | Promise<void>;
  onSelectNotification: (item: NotificationItem) => void | Promise<void>;
  onOpenSettings: () => void;
  onViewAll: () => void;
  buttonClassName?: string;
  iconClassName?: string;
}

export function formatRelativeNotificationTime(isoString?: string): string {
  if (!isoString) return 'Baru saja';
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return 'Baru saja';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} jam lalu`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Kemarin';
  if (diffDays < 7) return `${diffDays} hari lalu`;
  const diffWeeks = Math.floor(diffDays / 7);
  if (diffWeeks < 5) return `${diffWeeks} minggu lalu`;
  return new Date(ts).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getNotificationVisualMeta(item: NotificationItem): {
  Icon: React.ComponentType<{ className?: string }>;
  badgeClass: string;
  label: string;
} {
  const hay = `${item.category || ''} ${item.title || ''} ${item.message || ''}`.toLowerCase();

  if (hay.includes('kyc') || hay.includes('verifikasi identitas') || hay.includes('ktp')) {
    return {
      Icon: ShieldCheck,
      badgeClass:
        item.type === 'warning'
          ? 'bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400'
          : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400',
      label: 'Verifikasi KYC',
    };
  }
  if (item.type === 'withdrawal' || hay.includes('penarikan') || hay.includes('withdrawal') || hay.includes('payout')) {
    return {
      Icon: ArrowDownCircle,
      badgeClass: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400',
      label: 'Penarikan Dana',
    };
  }
  if (hay.includes('penghasilan') || hay.includes('earning') || hay.includes('cpm') || hay.includes('klik')) {
    return {
      Icon: DollarSign,
      badgeClass: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400',
      label: 'Penghasilan',
    };
  }
  if (item.type === 'payment' || hay.includes('top up') || hay.includes('top-up') || hay.includes('saldo')) {
    return {
      Icon: Wallet,
      badgeClass:
        item.type === 'warning'
          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
          : 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400',
      label: 'Saldo & Pembayaran',
    };
  }
  if (item.type === 'campaign' || hay.includes('kampanye') || hay.includes('cpc') || hay.includes('bid')) {
    return {
      Icon: Megaphone,
      badgeClass:
        item.type === 'warning' || hay.includes('health alert')
          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
          : 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400',
      label: 'Kampanye Iklan',
    };
  }
  if (item.type === 'maintenance') {
    return {
      Icon: Wrench,
      badgeClass: 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400',
      label: 'Pemeliharaan',
    };
  }
  if (item.type === 'warning') {
    return {
      Icon: AlertTriangle,
      badgeClass: 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400',
      label: 'Peringatan',
    };
  }
  if (item.type === 'announcement') {
    return {
      Icon: Sparkles,
      badgeClass: 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400',
      label: 'Pengumuman',
    };
  }
  return {
    Icon: Bell,
    badgeClass: 'bg-slate-100 dark:bg-slate-800 text-blue-600 dark:text-blue-400',
    label: 'Sistem',
  };
}

export function NotificationPopover({
  roleContext,
  notifications,
  unreadCount,
  dateTimePrefs,
  open: controlledOpen,
  onOpenChange,
  onMarkOneRead,
  onMarkAllRead,
  onSelectNotification,
  onOpenSettings,
  onViewAll,
  buttonClassName,
  iconClassName,
}: NotificationPopoverProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [mobilePanelStyle, setMobilePanelStyle] = useState<React.CSSProperties | undefined>(undefined);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) {
      setInternalOpen(next);
    }
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!isOpen) return;

    const updatePanelPosition = () => {
      if (typeof window === 'undefined') return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (vw >= 640) {
        setMobilePanelStyle(undefined);
        return;
      }
      const edgeGap = 12;
      const panelWidth = Math.min(vw - edgeGap * 2, 360);
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) {
        setMobilePanelStyle({
          position: 'fixed',
          top: 58,
          left: Math.max(edgeGap, (vw - panelWidth) / 2),
          right: 'auto',
          width: panelWidth,
        });
        return;
      }
      const idealLeft = rect.right - panelWidth;
      const clampedLeft = Math.max(edgeGap, Math.min(idealLeft, vw - panelWidth - edgeGap));
      const clampedTop = Math.max(54, Math.min(Math.round(rect.bottom + 8), Math.max(54, vh - 220)));
      setMobilePanelStyle({
        position: 'fixed',
        top: clampedTop,
        left: clampedLeft,
        right: 'auto',
        width: panelWidth,
      });
    };

    updatePanelPosition();

    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    window.addEventListener('resize', updatePanelPosition);
    window.addEventListener('scroll', updatePanelPosition, { passive: true });
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', updatePanelPosition);
      window.removeEventListener('scroll', updatePanelPosition);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const recentNotifications = useMemo(() => {
    return [...notifications]
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 20);
  }, [notifications]);

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(!isOpen)}
        aria-label={unreadCount > 0 ? `Notifikasi (${unreadCount} belum dibaca)` : 'Notifikasi'}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        title={unreadCount > 0 ? `Notifikasi (${unreadCount} belum dibaca)` : 'Notifikasi'}
        className={
          buttonClassName ||
          'relative p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0'
        }
      >
        <Bell className={iconClassName || 'w-4 h-4 sm:w-[18px] sm:h-[18px]'} />
        {unreadCount > 0 && (
          <span
            data-testid={`notif-badge-${roleContext}`}
            className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold font-mono tabular-nums flex items-center justify-center leading-none shadow-sm ring-2 ring-white dark:ring-slate-900"
          >
            {badgeText}
          </span>
        )}
      </button>

      <div
        role="dialog"
        data-testid={`notif-popover-${roleContext}`}
        aria-label="Panel Notifikasi"
        aria-hidden={!isOpen}
        style={mobilePanelStyle}
        className={`fixed sm:absolute right-3 sm:right-0 sm:mt-2.5 w-[min(calc(100vw-24px),360px)] sm:w-[min(calc(100vw-32px),392px)] max-h-[min(60vh,420px)] sm:max-h-[min(70vh,520px)] flex flex-col bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700/90 rounded-2xl shadow-[0_14px_40px_rgba(15,23,42,0.16)] dark:shadow-[0_14px_40px_rgba(0,0,0,0.5)] z-50 overflow-hidden origin-top-right transition-all duration-150 ease-out motion-reduce:transition-none ${
          isOpen
            ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 scale-95 -translate-y-1.5 pointer-events-none invisible'
        }`}
      >
        {/* Header */}
        <div className="px-3 py-2.5 sm:px-4 sm:py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-white dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <h3 className="text-[15px] sm:text-base font-bold text-slate-900 dark:text-white tracking-tight truncate">
              Notifikasi
            </h3>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-[10px] sm:text-[11px] font-mono font-bold tabular-nums shrink-0">
                {unreadCount} baru
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={unreadCount === 0 || markingAll}
              onClick={async () => {
                if (unreadCount === 0) return;
                setMarkingAll(true);
                try {
                  await onMarkAllRead();
                } finally {
                  setMarkingAll(false);
                }
              }}
              className="inline-flex items-center gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 disabled:opacity-45 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-default whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5 shrink-0" />
              <span>{markingAll ? 'Menyimpan...' : 'Tandai Semua Dibaca'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
              title="Pengaturan Notifikasi"
              aria-label="Pengaturan Notifikasi"
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable List */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800/80">
          {recentNotifications.length === 0 ? (
            <div className="py-7 sm:py-10 px-5 sm:px-6 text-center space-y-2">
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 flex items-center justify-center mx-auto">
                <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <p className="text-[13px] sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
                Belum ada notifikasi
              </p>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {roleContext === 'publisher'
                  ? 'Aktivitas penghasilan, verifikasi KTP, penarikan dana, dan pengumuman Shortlinku akan tampil di sini.'
                  : 'Pembaruan kampanye, optimasi CPC/bid, saldo iklan, dan pengumuman Shortlinku akan tampil di sini.'}
              </p>
            </div>
          ) : (
            recentNotifications.map((item) => {
              const { Icon, badgeClass, label } = getNotificationVisualMeta(item);
              const isUnread = !item.isRead;
              const formattedFullDate = dateTimePrefs
                ? formatUserDateTime(item.createdAt, dateTimePrefs)
                : new Date(item.createdAt).toLocaleString('id-ID');

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={async () => {
                    if (isUnread) {
                      await onMarkOneRead(item);
                    }
                    setOpen(false);
                    await onSelectNotification(item);
                  }}
                  className={`w-full text-left px-3 py-2.5 sm:px-4 sm:py-3 flex items-start gap-2.5 sm:gap-3 transition-colors cursor-pointer ${
                    isUnread
                      ? 'bg-blue-50/55 dark:bg-blue-950/25 hover:bg-blue-50 dark:hover:bg-blue-950/40'
                      : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div
                    className={`w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${badgeClass}`}
                    aria-hidden="true"
                  >
                    <Icon className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                  </div>

                  <div className="flex-1 min-w-0 space-y-0.5">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={`text-xs sm:text-[13px] leading-snug line-clamp-2 ${
                          isUnread
                            ? 'font-bold text-slate-900 dark:text-white'
                            : 'font-semibold text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {item.title}
                      </p>
                      {isUnread && (
                        <span
                          className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0 mt-1"
                          title="Belum dibaca"
                        />
                      )}
                    </div>

                    <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                      {item.message}
                    </p>

                    <div className="flex items-center gap-1.5 pt-0.5 text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-medium text-slate-600 dark:text-slate-300 truncate">{label}</span>
                      <span>·</span>
                      <time dateTime={item.createdAt} title={formattedFullDate} className="shrink-0">
                        {formatRelativeNotificationTime(item.createdAt)}
                      </time>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-3 py-2 sm:py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/95 shrink-0">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onViewAll();
            }}
            className="w-full py-1.5 sm:py-2 px-3 rounded-xl text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors cursor-pointer text-center"
          >
            Lihat Semua Notifikasi
          </button>
        </div>
      </div>
    </div>
  );
}
