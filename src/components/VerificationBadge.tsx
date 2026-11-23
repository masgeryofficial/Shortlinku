import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BadgeCheck, ShieldCheck, CheckCircle2, Award, Star, Shield, X } from 'lucide-react';
import { hasVerifiedBadge } from '../lib/defaults';

export interface VerificationBadgeUser {
  fullName?: string;
  username?: string;
  role?: string;
  avatarUrl?: string;
  identityVerified?: boolean;
  identityVerificationStatus?: string;
  identityVerifiedAt?: string;
  identityReviewedByType?: string;
  badgeType?: string;
  badgeLabel?: string;
  badgeColor?: string;
  badgeAssignedAt?: string;
}

interface VerificationBadgeProps {
  user?: VerificationBadgeUser | null;
  size?: 'xs' | 'sm' | 'md';
  darkBg?: boolean;
  label?: string;
  className?: string;
  alwaysShow?: boolean;
}

export const VerificationBadge: React.FC<VerificationBadgeProps> = ({
  user,
  size = 'sm',
  darkBg = false,
  label,
  className = '',
  alwaysShow = false,
}) => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const hasCustomBadge = Boolean(user?.badgeType && user.badgeType !== 'none');
  const verified = hasVerifiedBadge(user);

  if (!alwaysShow && (!user || (!verified && !hasCustomBadge))) return null;

  const isSuperAdmin = user?.role === 'super_admin';
  const isAdminRole = user?.role === 'admin' || isSuperAdmin;
  const iconSizeClass =
    size === 'xs' ? 'w-3.5 h-3.5' : size === 'md' ? 'w-5 h-5' : 'w-4 h-4';

  const customColor = user?.badgeColor || '';
  const colorClass = darkBg
    ? 'text-blue-400 hover:text-blue-300'
    : 'text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300';

  const roleDisplay = isSuperAdmin
    ? 'Super Admin'
    : user?.role === 'admin'
    ? 'Admin'
    : user?.role === 'advertiser'
    ? 'Advertiser'
    : user?.role === 'both'
    ? 'Publisher & Advertiser'
    : 'Publisher';

  const activeBadgeLabel =
    label ||
    (hasCustomBadge && user?.badgeLabel
      ? user.badgeLabel
      : isAdminRole
      ? `${roleDisplay} Terverifikasi`
      : 'Verified Publisher');

  const BadgeIconComp =
    user?.badgeType === 'top_publisher'
      ? Star
      : user?.badgeType === 'trusted_partner'
      ? Award
      : user?.badgeType === 'official_admin'
      ? Shield
      : BadgeCheck;

  const triggerOpen = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setOpen(true);
  };

  return (
    <>
      <span
        role="button"
        tabIndex={0}
        onClick={triggerOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            triggerOpen(e);
          }
        }}
        title={user?.badgeLabel ? `Badge: ${user.badgeLabel}` : 'Klik untuk melihat detail Badge Verifikasi'}
        aria-label={user?.badgeLabel ? `Badge ${user.badgeLabel}. Klik untuk detail.` : 'Akun ini telah diverifikasi. Klik untuk melihat detail.'}
        style={!label && customColor ? { color: customColor } : undefined}
        className={`inline-flex items-center gap-1 cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded transition-transform active:scale-95 ${
          !customColor ? colorClass : ''
        } ${className}`}
      >
        <BadgeIconComp className={`${iconSizeClass} shrink-0`} />
        {label && <span>{label}</span>}
      </span>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-slate-900/60 dark:bg-black/75 backdrop-blur-[1px] flex items-center justify-center p-4"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="verification-badge-dialog-title"
          >
            <div
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-5 text-slate-900 dark:text-slate-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-11 h-11 rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0"
                    style={customColor ? { borderColor: customColor, color: customColor } : undefined}
                  >
                    <BadgeIconComp className={`w-6 h-6 ${!customColor ? 'text-blue-600 dark:text-blue-400' : ''}`} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {user?.fullName || user?.username || roleDisplay}
                      </p>
                      <BadgeIconComp
                        className={`w-4 h-4 shrink-0 ${!customColor ? 'text-blue-600 dark:text-blue-400' : ''}`}
                        style={customColor ? { color: customColor } : undefined}
                      />
                    </div>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                      {user?.username ? `@${user.username} · ` : ''}
                      {roleDisplay}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Tutup detail verifikasi"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70 p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <BadgeIconComp
                    className={`w-5 h-5 shrink-0 ${!customColor ? 'text-blue-600 dark:text-blue-400' : ''}`}
                    style={customColor ? { color: customColor } : undefined}
                  />
                  <h3
                    id="verification-badge-dialog-title"
                    className="text-base font-bold text-slate-900 dark:text-white"
                  >
                    {hasCustomBadge ? activeBadgeLabel : 'Akun ini telah diverifikasi'}
                  </h3>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  Lencana akun resmi Shortlinku diberikan berdasarkan verifikasi identitas maupun penghargaan kredibilitas oleh tim pengelola platform.
                </p>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      Status Verifikasi: {roleDisplay} Terverifikasi
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      {isAdminRole
                        ? `Akun ${roleDisplay} memperoleh lencana terverifikasi secara otomatis sebagai pengelola resmi platform tanpa memerlukan pengajuan verifikasi identitas.`
                        : 'Akun Publisher ini telah berhasil melakukan verifikasi identitas (KTP & scan wajah) atau disetujui oleh Admin untuk memperoleh lencana terverifikasi.'}
                    </p>
                  </div>
                </div>

                {!isAdminRole && (user?.identityVerifiedAt || user?.identityReviewedByType) && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        Disetujui oleh:{' '}
                        <strong className="uppercase">
                          {user?.identityReviewedByType === 'admin'
                            ? 'Admin Panel'
                            : 'Sistem Verifikasi'}
                        </strong>
                      </span>
                    </span>
                    {user?.identityVerifiedAt && (
                      <span className="font-mono text-slate-500 dark:text-slate-400">
                        {new Date(user.identityVerifiedAt).toLocaleDateString('id-ID', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </span>
                    )}
                  </div>
                )}

                <p className="pt-2 border-t border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 dark:text-slate-400">
                  Lencana terverifikasi diberikan kepada <strong>Admin</strong>, <strong>Super Admin</strong>, dan <strong>Publisher</strong> yang telah berhasil melakukan verifikasi identitas.
                </p>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="px-4 py-2 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
