import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Loader2,
  LogIn,
  LayoutDashboard,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from './BrandMark';

interface VerifyEmailPageProps {
  onNavigate: (view: 'landing' | 'login' | 'dashboard' | 'advertiser') => void;
}

type VerifyPhase = 'verifying' | 'verified_active' | 'verified_pending_approval' | 'error';

export function VerifyEmailPage({ onNavigate }: VerifyEmailPageProps) {
  const { firebaseUser, profile, refreshAccount } = useAuth();
  const [phase, setPhase] = useState<VerifyPhase>('verifying');
  const [verifiedEmail, setVerifiedEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [verifiedRole, setVerifiedRole] = useState<string>('');
  const [verifiedWorkspace, setVerifiedWorkspace] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState('');
  const [alreadyVerified, setAlreadyVerified] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const token = (params.get('token') || '').trim();
    const uid = (params.get('uid') || '').trim();

    if (!token || !uid) {
      setPhase('error');
      setErrorMsg('Tautan aktivasi tidak lengkap. Pastikan Anda membuka tautan penuh dari email aktivasi.');
      return;
    }

    (async () => {
      try {
        const resp = await fetch('/api/registration/verify-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uid, token }),
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok || !data?.ok) {
          setPhase('error');
          setErrorMsg(data?.error || 'Tautan aktivasi tidak valid atau telah kedaluwarsa.');
          return;
        }

        setVerifiedEmail(String(data.email || ''));
        setFullName(String(data.fullName || ''));
        setVerifiedRole(String(data.role || ''));
        setVerifiedWorkspace(String(data.activeWorkspace || ''));
        setAlreadyVerified(Boolean(data.alreadyVerified));

        if (data.status === 'pending') {
          setPhase('verified_pending_approval');
        } else {
          setPhase('verified_active');
        }

        if (firebaseUser) {
          await refreshAccount().catch(() => {});
        }
      } catch (err: any) {
        setPhase('error');
        setErrorMsg(err?.message || 'Gagal memverifikasi email aktivasi.');
      }
    })();
  }, [firebaseUser, refreshAccount]);

  const handleContinueDashboard = async () => {
    const res = await refreshAccount().catch(() => undefined);
    const role = res?.role || profile?.role || verifiedRole;
    const workspace = res?.activeWorkspace || profile?.activeWorkspace || verifiedWorkspace;
    if (role === 'advertiser' || (role === 'both' && workspace === 'advertiser')) {
      onNavigate('advertiser');
    } else {
      onNavigate('dashboard');
    }
  };

  return (
    <div className="sl-app-shell min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      <header className="sl-navbar bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <BrandMark onClick={() => onNavigate('landing')} />
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Beranda</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 sm:p-8 space-y-6">
          {phase === 'verifying' && (
            <div className="text-center space-y-3 py-4">
              <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center mx-auto">
                <Loader2 className="w-6 h-6 text-blue-700 dark:text-blue-400 animate-spin" />
              </div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                Memverifikasi Aktivasi Email...
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sedang memvalidasi token aktivasi akun Shortlinku Anda.
              </p>
            </div>
          )}

          {phase === 'verified_active' && (
            <>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6 text-emerald-700 dark:text-emerald-400" />
                </div>
                <div>
                  <span className="inline-block px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded text-[11px] font-bold uppercase">
                    {alreadyVerified ? 'Sudah Terverifikasi' : 'Aktivasi Berhasil'}
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-1.5">
                    Email Akun Anda Telah Aktif
                  </h1>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-950 dark:text-emerald-200 space-y-1.5 leading-relaxed">
                <p>
                  {fullName ? `Halo ${fullName}, ` : ''}alamat email{' '}
                  {verifiedEmail ? <strong className="font-mono">{verifiedEmail}</strong> : 'Anda'} telah berhasil
                  diverifikasi melalui tautan aktivasi SMTP.
                </p>
                <p>Akun Anda kini aktif dan siap digunakan untuk mengakses dashboard Shortlinku.</p>
              </div>

              <div className="space-y-2.5">
                {firebaseUser ? (
                  <button
                    type="button"
                    onClick={() => void handleContinueDashboard()}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <LayoutDashboard className="w-4 h-4" />
                    <span>Masuk ke Dashboard Sekarang</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate('login')}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>Masuk ke Akun Shortlinku</span>
                  </button>
                )}
              </div>
            </>
          )}

          {phase === 'verified_pending_approval' && (
            <>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
                  <Clock className="w-6 h-6 text-blue-700 dark:text-blue-400" />
                </div>
                <div>
                  <span className="inline-block px-2 py-0.5 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded text-[11px] font-bold uppercase">
                    Email Terverifikasi
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-1.5">
                    Menunggu Persetujuan Admin
                  </h1>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-950 dark:text-blue-200 space-y-2 leading-relaxed">
                <p>
                  Email {verifiedEmail ? <strong className="font-mono">{verifiedEmail}</strong> : 'Anda'} telah berhasil
                  diverifikasi.
                </p>
                <p>
                  Saat ini kebijakan persetujuan pendaftar baru aktif, sehingga akun Anda sedang ditinjau Admin. Anda
                  akan menerima email notifikasi SMTP setelah disetujui.
                </p>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('landing')}
                className="w-full py-2.5 px-4 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
              >
                Kembali ke Beranda
              </button>
            </>
          )}

          {phase === 'error' && (
            <>
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-6 h-6 text-red-700 dark:text-red-400" />
                </div>
                <div>
                  <span className="inline-block px-2 py-0.5 bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800 rounded text-[11px] font-bold uppercase">
                    Verifikasi Gagal
                  </span>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-1.5">
                    Tautan Aktivasi Tidak Valid
                  </h1>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-900 dark:text-red-200 leading-relaxed">
                {errorMsg}
              </div>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('login')}
                  className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Masuk untuk Kirim Ulang Email Aktivasi
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('landing')}
                  className="w-full py-2.5 px-4 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Kembali ke Beranda
                </button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
