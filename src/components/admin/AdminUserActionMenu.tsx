import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MoreVertical,
  BarChart3,
  Edit3,
  Award,
  ShieldAlert,
  Trash2,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { UserProfile } from '../../types';

export type AdminUserRowAction =
  | 'traffic'
  | 'edit'
  | 'badge'
  | 'sanction'
  | 'delete'
  | 'approve_pending'
  | 'reject_pending';

interface AdminUserActionMenuProps {
  user: UserProfile;
  rowProtected?: boolean;
  onAction: (action: AdminUserRowAction, user: UserProfile) => void;
}

export const AdminUserActionMenu: React.FC<AdminUserActionMenuProps> = ({
  user,
  rowProtected = false,
  onAction,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = () => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 224;
    const estimatedHeight = user.status === 'pending' ? 310 : 240;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    const top = openUp ? rect.top - 8 : rect.bottom + 8;
    const left = Math.min(window.innerWidth - menuWidth - 12, Math.max(12, rect.right - menuWidth));
    setCoords({ top, left, openUp });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        btnRef.current &&
        !btnRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScrollOrResize = () => updatePosition();
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, user.status]);

  const fire = (action: AdminUserRowAction) => {
    setOpen(false);
    onAction(action, user);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Menu aksi untuk ${user.fullName || user.username}`}
        className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-200 transition-colors cursor-pointer"
      >
        <MoreVertical className="w-4 h-4" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              transform: coords.openUp ? 'translateY(-100%)' : 'none',
            }}
            className="w-56 bg-white dark:bg-slate-900 rounded-xl shadow-[0_14px_36px_rgba(15,23,42,0.16)] border border-slate-200 dark:border-slate-700 py-1.5 z-[120] overflow-hidden"
          >
            {user.status === 'pending' && !rowProtected && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => fire('approve_pending')}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer text-left"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Setujui Pendaftaran</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => fire('reject_pending')}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer text-left"
                >
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>Tolak Pendaftaran</span>
                </button>
                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
              </>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => fire('traffic')}
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-left"
            >
              <BarChart3 className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>Detail Traffic</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => fire('edit')}
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-left"
            >
              <Edit3 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Edit</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => fire('badge')}
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-left"
            >
              <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Beri Badge</span>
            </button>

            {!rowProtected && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => fire('sanction')}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer text-left"
                >
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Suspend / Banned</span>
                </button>
                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => fire('delete')}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer text-left"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>Hapus</span>
                </button>
              </>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
