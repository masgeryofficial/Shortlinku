import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, googleAuthProvider } from '../lib/firebase';
import {
  cancelAccountDeletion,
  checkAndSyncUserModerationStatus,
  ensureUserDocuments,
  getPlatformSettings,
  getUserProfileDoc,
  isFirestoreQuotaDegraded,
  onFirestoreQuotaDegraded,
  syncCurrentUserSnapshotToServer,
  syncPublisherClicksAndEarnings,
} from '../lib/dbService';
import { ADMIN_EMAIL, DEFAULT_PLATFORM_SETTINGS } from '../lib/defaults';
import { getCurrentDeviceSessionId, getOrCreateDeviceSessionId, rotateDeviceSessionId } from '../lib/deviceSession';
import { syncBlockedAdsForUser } from '../lib/adFeedback';
import { BanType, PlatformSettings, UserPrivate, UserProfile } from '../types';

export interface AccountRestrictionInfo {
  uid: string;
  username: string;
  email: string;
  status: 'pending_email_verification' | 'pending' | 'suspended' | 'banned' | 'pending_deletion' | 'deleted';
  suspendDays?: number;
  suspendedUntil?: string;
  suspendedUntilMs?: number;
  banType?: BanType;
  bannedAt?: string;
  deletionRequestedAt?: string;
  scheduledDeletionAt?: string;
  scheduledDeletionMs?: number;
  deletedAt?: string;
  reason?: string;
  moderationSource?: 'admin' | 'auto_system' | '';
  activationPreviewUrl?: string;
}

interface AuthResultInfo {
  role: UserProfile['role'];
  isAdmin: boolean;
  restricted?: AccountRestrictionInfo | null;
}

interface AdminPanelSession {
  username: string;
  token: string;
}

export interface DetectedGeoInfo {
  countryCode: string;
  countryName: string;
  suggestedCurrency: 'USD' | 'IDR' | 'EUR' | 'GBP' | 'SGD';
  source: string;
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  privateInfo: UserPrivate | null;
  platformSettings: PlatformSettings;
  detectedGeo: DetectedGeoInfo | null;
  isFirebaseAdmin: boolean;
  adminPanelSession: AdminPanelSession | null;
  isAdmin: boolean;
  restrictedAccountNotice: AccountRestrictionInfo | null;
  clearRestriction: () => void;
  maintenanceKickNotice: string | null;
  clearMaintenanceKickNotice: () => void;
  firestoreQuotaExceeded: boolean;
  loading: boolean;
  signInWithGoogle: (referredBy?: string) => Promise<AuthResultInfo>;
  loginWithEmail: (email: string, password: string) => Promise<AuthResultInfo>;
  registerWithEmail: (data: {
    fullName: string;
    username: string;
    email: string;
    password: string;
    phone: string;
    country: string;
    role: 'publisher' | 'advertiser' | 'both';
    referredBy?: string;
  }) => Promise<AuthResultInfo>;
  loginAdminPanel: (username: string, password: string, otpCode?: string) => Promise<{ requires2FA?: boolean; message?: string }>;
  logoutAdminPanel: () => void;
  sendResetEmail: (email: string) => Promise<void>;
  resendVerification: () => Promise<{ previewUrl?: string; detail?: string } | void>;
  cancelPendingAccountDeletion: () => Promise<void>;
  logout: () => Promise<void>;
  refreshAccount: (opts?: { keepInDashboard?: boolean }) => Promise<void>;
}

const ADMIN_SESSION_STORAGE_KEY = 'shortlinku_admin_session';

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [privateInfo, setPrivateInfo] = useState<UserPrivate | null>(null);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  const [adminPanelSession, setAdminPanelSession] = useState<AdminPanelSession | null>(null);
  const [detectedGeo, setDetectedGeo] = useState<DetectedGeoInfo | null>(null);
  const [restrictedAccountNotice, setRestrictedAccountNotice] = useState<AccountRestrictionInfo | null>(null);
  const [maintenanceKickNotice, setMaintenanceKickNotice] = useState<string | null>(null);
  const [firestoreQuotaExceeded, setFirestoreQuotaExceeded] = useState<boolean>(() => isFirestoreQuotaDegraded());
  const [authReady, setAuthReady] = useState(false);
  const [adminSessionReady, setAdminSessionReady] = useState(false);
  const pendingAuthOptsRef = useRef<any>(null);
  const forceNewSessionRef = useRef<boolean>(false);
  const suppressAuthObserverRef = useRef<boolean>(false);
  const activeLoadRef = useRef<Map<string, Promise<AuthResultInfo>>>(new Map());

  useEffect(() => {
    let active = true;
    const CURRENCY_BY_COUNTRY: Record<string, 'USD' | 'IDR' | 'EUR' | 'GBP' | 'SGD'> = {
      ID: 'IDR',
      SG: 'SGD',
      GB: 'GBP',
      UK: 'GBP',
      DE: 'EUR',
      FR: 'EUR',
      NL: 'EUR',
      ES: 'EUR',
      IT: 'EUR',
      PT: 'EUR',
      BE: 'EUR',
      AT: 'EUR',
      IE: 'EUR',
      FI: 'EUR',
    };
    const detectGeo = async () => {
      try {
        const res = await fetch('/api/public/geo-detect');
        if (res.ok) {
          const data = await res.json();
          if (active && data?.countryCode) {
            setDetectedGeo({
              countryCode: String(data.countryCode).toUpperCase(),
              countryName: String(data.countryName || 'Indonesia'),
              suggestedCurrency:
                data.suggestedCurrency ||
                CURRENCY_BY_COUNTRY[String(data.countryCode).toUpperCase()] ||
                'USD',
              source: String(data.source || 'server'),
            });
            return;
          }
        }
      } catch {
        // Fallback to external IP API below
      }
      try {
        const ext = await fetch('https://ipapi.co/json/');
        if (ext.ok) {
          const data = await ext.json();
          if (active && data?.country_code) {
            const cc = String(data.country_code).toUpperCase();
            const rawCur = String(data.currency || '').toUpperCase();
            const suggested: 'USD' | 'IDR' | 'EUR' | 'GBP' | 'SGD' =
              rawCur === 'IDR' || rawCur === 'EUR' || rawCur === 'GBP' || rawCur === 'SGD' || rawCur === 'USD'
                ? (rawCur as 'USD' | 'IDR' | 'EUR' | 'GBP' | 'SGD')
                : CURRENCY_BY_COUNTRY[cc] || 'USD';
            setDetectedGeo({
              countryCode: cc,
              countryName: String(data.country_name || 'Indonesia'),
              suggestedCurrency: suggested,
              source: 'ipapi',
            });
          }
        }
      } catch {
        // Silent fallback
      }
    };
    void detectGeo();
    return () => {
      active = false;
    };
  }, []);

  const loadAccountData = useCallback(async (user: User, opts?: any): Promise<AuthResultInfo> => {
    const existingLoad = activeLoadRef.current.get(user.uid);
    if (existingLoad) {
      return existingLoad;
    }

    const effectiveOpts = opts ?? pendingAuthOptsRef.current ?? undefined;
    pendingAuthOptsRef.current = null;

    const task = (async (): Promise<AuthResultInfo> => {
      const [{ profile: p, privateInfo: priv }, settings] = await Promise.all([
        ensureUserDocuments(user, effectiveOpts),
        getPlatformSettings(),
      ]);
      setPlatformSettings(settings);

      let finalProfile = await checkAndSyncUserModerationStatus(user, p);

      const isProtectedSuperAdmin = user.email === ADMIN_EMAIL && user.emailVerified;
      const isPrivilegedAccount =
        isProtectedSuperAdmin ||
        ((finalProfile.role === 'admin' || finalProfile.role === 'super_admin') &&
          finalProfile.status !== 'suspended' &&
          finalProfile.status !== 'banned');

      if (settings.maintenanceMode && !isPrivilegedAccount) {
        setMaintenanceKickNotice(
          settings.maintenanceMessage ||
            'Situs sedang dalam pemeliharaan terjadwal. Akun Publisher dan Advertiser otomatis dikeluarkan sementara demi keamanan sistem.'
        );
        setProfile(null);
        setPrivateInfo(null);
        await signOut(auth).catch(() => {});
        return { role: finalProfile.role, isAdmin: false, restricted: null };
      }

      const nowMs = Date.now();

      const isPermanentlyDeleted = !isProtectedSuperAdmin && finalProfile.deletionStatus === 'deleted';
      if (isPermanentlyDeleted) {
        const notice: AccountRestrictionInfo = {
          uid: user.uid,
          username: finalProfile.username,
          email: user.email || priv.email || '',
          status: 'deleted',
          deletedAt: finalProfile.deletedAt || new Date(nowMs).toISOString(),
          reason:
            finalProfile.deletionReason ||
            'Akun telah dihapus permanen setelah melewati masa tenggang 30 hari. Seluruh penghasilan, tautan, dan data tidak dapat dipulihkan.',
        };
        setRestrictedAccountNotice(notice);
        setProfile(null);
        setPrivateInfo(null);
        await signOut(auth).catch(() => {});
        return { role: finalProfile.role, isAdmin: false, restricted: notice };
      }

      const suspendedUntilMs =
        Number(finalProfile.suspendedUntilMs || 0) ||
        (finalProfile.suspendedUntil ? new Date(finalProfile.suspendedUntil).getTime() : 0);

      const isActiveSuspend =
        !isProtectedSuperAdmin &&
        finalProfile.status === 'suspended' &&
        (suspendedUntilMs <= 0 || nowMs < suspendedUntilMs);
      const isBanned = !isProtectedSuperAdmin && finalProfile.status === 'banned';

      if (isActiveSuspend || isBanned) {
        const notice: AccountRestrictionInfo = {
          uid: user.uid,
          username: finalProfile.username,
          email: user.email || priv.email || '',
          status: isBanned ? 'banned' : 'suspended',
          suspendDays: finalProfile.suspendDays || 7,
          suspendedUntil: finalProfile.suspendedUntil || (suspendedUntilMs ? new Date(suspendedUntilMs).toISOString() : ''),
          suspendedUntilMs: suspendedUntilMs || undefined,
          banType: finalProfile.banType === 'permanent' ? 'permanent' : 'temporary',
          bannedAt: finalProfile.bannedAt || '',
          reason: finalProfile.moderationReason || '',
          moderationSource: finalProfile.moderationSource || 'admin',
        };
        setRestrictedAccountNotice(notice);
        setProfile(null);
        setPrivateInfo(null);
        await signOut(auth).catch(() => {});
        return { role: finalProfile.role, isAdmin: false, restricted: notice };
      }

      let smtpEmailVerified = Boolean(user.emailVerified || finalProfile.smtpEmailVerified);
      if (settings.requireEmailSmtpVerification && !isProtectedSuperAdmin && !user.emailVerified) {
        try {
          const idToken = await user.getIdToken();
          const statusRes = await fetch('/api/registration/activation-status', {
            headers: { Authorization: `Bearer ${idToken}` },
          });
          if (statusRes.ok) {
            const statusJson = await statusRes.json().catch(() => null);
            if (typeof statusJson?.smtpEmailVerified === 'boolean') {
              smtpEmailVerified = statusJson.smtpEmailVerified;
            }
          }
        } catch {
          // Keep fallback value if network request fails temporarily
        }

        if (!smtpEmailVerified) {
          const notice: AccountRestrictionInfo = {
            uid: user.uid,
            username: finalProfile.username,
            email: user.email || priv.email || '',
            status: 'pending_email_verification',
            reason:
              'Tautan aktivasi akun telah dikirim ke email Anda melalui server SMTP platform. Klik tautan aktivasi di email Anda untuk mengaktifkan akun.',
            activationPreviewUrl: effectiveOpts?.activationPreviewUrl,
          };
          setRestrictedAccountNotice(notice);
          setProfile(null);
          setPrivateInfo(null);
          return { role: finalProfile.role, isAdmin: false, restricted: notice };
        }
      }

      const isPendingApproval = !isProtectedSuperAdmin && finalProfile.status === 'pending';
      if (isPendingApproval) {
        const notice: AccountRestrictionInfo = {
          uid: user.uid,
          username: finalProfile.username,
          email: user.email || priv.email || '',
          status: 'pending',
          reason:
            finalProfile.moderationReason ||
            'Pendaftaran akun Anda telah kami terima dan sedang menunggu persetujuan Admin. Anda akan menerima pemberitahuan email SMTP setelah akun diaktifkan.',
        };
        setRestrictedAccountNotice(notice);
        setProfile(null);
        setPrivateInfo(null);
        await signOut(auth).catch(() => {});
        return { role: finalProfile.role, isAdmin: false, restricted: notice };
      }

      const scheduledDeletionMs =
        Number(finalProfile.scheduledDeletionMs || 0) ||
        (finalProfile.scheduledDeletionAt ? new Date(finalProfile.scheduledDeletionAt).getTime() : 0);
      const isPendingDeletion = !isProtectedSuperAdmin && finalProfile.deletionStatus === 'pending_deletion';

      if (isPendingDeletion && !effectiveOpts?.keepInDashboard) {
        const notice: AccountRestrictionInfo = {
          uid: user.uid,
          username: finalProfile.username,
          email: user.email || priv.email || '',
          status: 'pending_deletion',
          deletionRequestedAt: finalProfile.deletionRequestedAt || '',
          scheduledDeletionAt:
            finalProfile.scheduledDeletionAt ||
            (scheduledDeletionMs ? new Date(scheduledDeletionMs).toISOString() : ''),
          scheduledDeletionMs: scheduledDeletionMs || undefined,
          reason: finalProfile.deletionReason || '',
        };
        setRestrictedAccountNotice(notice);
        setProfile(finalProfile);
        setPrivateInfo(priv);
        return { role: finalProfile.role, isAdmin: false, restricted: notice };
      }

      setRestrictedAccountNotice(null);

      if (user.emailVerified && !isFirestoreQuotaDegraded()) {
        try {
          const syncRes = await syncPublisherClicksAndEarnings(user.uid);
          if (syncRes.addedEarnings > 0) {
            const fresh = await getUserProfileDoc(user.uid);
            if (fresh) finalProfile = fresh;
          }
        } catch {
          // Non-fatal if Firestore quota is temporarily exceeded
        }
      }

      // Verify & register active device/browser session with backend
      const shouldForceNew = Boolean(effectiveOpts?.forceNewSession || forceNewSessionRef.current);
      forceNewSessionRef.current = false;
      try {
        const idToken = await user.getIdToken();
        const sessionId = getOrCreateDeviceSessionId();
        const sessRes = await fetch('/api/user/sessions/register', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ sessionId, forceNew: shouldForceNew }),
        });
        if (sessRes.ok) {
          const sessJson = await sessRes.json().catch(() => null);
          if (sessJson?.revoked) {
            setProfile(null);
            setPrivateInfo(null);
            await signOut(auth).catch(() => {});
            return { role: finalProfile.role, isAdmin: false, restricted: null };
          }
        }
      } catch {
        // Non-fatal if offline or temporary network hiccup
      }

      setProfile(finalProfile);
      setPrivateInfo(priv);
      void syncCurrentUserSnapshotToServer(user, finalProfile, priv);
      void syncBlockedAdsForUser(user.uid).catch(() => {});

      const userIsAdmin = Boolean(
        user.emailVerified &&
          (user.email === ADMIN_EMAIL ||
            ((finalProfile.role === 'admin' || finalProfile.role === 'super_admin') &&
              finalProfile.status !== 'suspended' &&
              finalProfile.status !== 'banned'))
      );
      if (userIsAdmin) {
        user.getIdToken().then((idToken) =>
          fetch('/api/admin/login-log', {
            method: 'POST',
            headers: { Authorization: `Bearer ${idToken}` },
          })
        ).catch(() => {});
      }
      return { role: finalProfile.role, isAdmin: userIsAdmin, restricted: null };
    })();

    activeLoadRef.current.set(user.uid, task);
    try {
      return await task;
    } finally {
      activeLoadRef.current.delete(user.uid);
    }
  }, []);

  useEffect(() => {
    const unsubQuota = onFirestoreQuotaDegraded((degraded) => {
      setFirestoreQuotaExceeded(degraded);
    });

    getPlatformSettings().then(setPlatformSettings).catch(() => {});

    // Realtime listener for global settings (maintenance mode, theme, favicon)
    const unsubSettings = onSnapshot(
      doc(db, 'admin_settings', 'public'),
      (snap) => {
        if (snap.exists()) {
          const fsData = snap.data() as Partial<PlatformSettings>;
          setPlatformSettings((prev) => {
            if (prev.updatedAt && fsData.updatedAt && String(prev.updatedAt) > String(fsData.updatedAt)) {
              return prev;
            }
            return { ...DEFAULT_PLATFORM_SETTINGS, ...fsData };
          });
        }
      },
      () => {
        // Fallback already populated by initial getPlatformSettings()
      }
    );

    try {
      const raw = sessionStorage.getItem(ADMIN_SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AdminPanelSession;
        if (parsed?.token) {
          fetch('/api/admin/session', { headers: { 'x-admin-token': parsed.token } })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
              if (data?.authenticated) {
                setAdminPanelSession({ username: data.username || parsed.username, token: parsed.token });
              } else {
                sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
              }
            })
            .catch(() => {})
            .finally(() => setAdminSessionReady(true));
        } else {
          setAdminSessionReady(true);
        }
      } else {
        setAdminSessionReady(true);
      }
    } catch {
      setAdminSessionReady(true);
    }

    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        if (!suppressAuthObserverRef.current) {
          try {
            await loadAccountData(user);
          } catch (err) {
            console.error('Failed loading account data:', err);
          }
        }
      } else {
        setProfile(null);
        setPrivateInfo(null);
      }
      setAuthReady(true);
    });
    return () => {
      unsub();
      unsubSettings();
      unsubQuota();
    };
  }, [loadAccountData]);

  // Auto-logout active Publishers & Advertisers immediately when Maintenance Mode turns ON
  useEffect(() => {
    if (!platformSettings.maintenanceMode) return;
    if (adminPanelSession) return;
    if (!firebaseUser) return;
    const isPrivAdmin =
      firebaseUser.email === ADMIN_EMAIL ||
      profile?.role === 'admin' ||
      profile?.role === 'super_admin';
    if (isPrivAdmin) return;
    if (!profile) return;

    setMaintenanceKickNotice(
      platformSettings.maintenanceMessage ||
        'Situs sedang dalam pemeliharaan (Maintenance). Akun Publisher dan Advertiser otomatis dikeluarkan sementara.'
    );
    setProfile(null);
    setPrivateInfo(null);
    void signOut(auth).catch(() => {});
  }, [
    platformSettings.maintenanceMode,
    platformSettings.maintenanceMessage,
    firebaseUser,
    profile,
    adminPanelSession,
  ]);

  const loginAdminPanel = async (
    username: string,
    password: string,
    otpCode?: string
  ): Promise<{ requires2FA?: boolean; message?: string }> => {
    const resp = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, ...(otpCode ? { otpCode } : {}) }),
    });
    const data = await resp.json();
    if (data?.requires2FA) {
      return { requires2FA: true, message: data.message };
    }
    if (!resp.ok || !data.token) {
      throw new Error(data.error || 'Username atau Password Admin salah.');
    }
    const sess: AdminPanelSession = { username: data.username || username, token: data.token };
    setAdminPanelSession(sess);
    try {
      sessionStorage.setItem(ADMIN_SESSION_STORAGE_KEY, JSON.stringify(sess));
    } catch {
      // ignore
    }
    return { requires2FA: false };
  };

  const logoutAdminPanel = () => {
    setAdminPanelSession(null);
    try {
      sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const signInWithGoogle = async (referredBy?: string): Promise<AuthResultInfo> => {
    rotateDeviceSessionId();
    forceNewSessionRef.current = true;
    pendingAuthOptsRef.current = referredBy ? { referredBy, forceNewSession: true } : { forceNewSession: true };
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      return await loadAccountData(
        cred.user,
        referredBy ? { referredBy, forceNewSession: true } : { forceNewSession: true }
      );
    } finally {
      pendingAuthOptsRef.current = null;
      forceNewSessionRef.current = false;
    }
  };

  const loginWithEmail = async (email: string, password: string): Promise<AuthResultInfo> => {
    rotateDeviceSessionId();
    forceNewSessionRef.current = true;
    pendingAuthOptsRef.current = { forceNewSession: true };
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      return await loadAccountData(cred.user, { forceNewSession: true });
    } finally {
      pendingAuthOptsRef.current = null;
      forceNewSessionRef.current = false;
    }
  };

  const registerWithEmail = async (data: {
    fullName: string;
    username: string;
    email: string;
    password: string;
    phone: string;
    country: string;
    role: 'publisher' | 'advertiser' | 'both';
    referredBy?: string;
  }): Promise<AuthResultInfo> => {
    rotateDeviceSessionId();
    forceNewSessionRef.current = true;
    suppressAuthObserverRef.current = true;
    const regOpts: any = {
      fullName: data.fullName,
      username: data.username,
      phone: data.phone,
      country: data.country,
      role: data.role,
      referredBy: data.referredBy,
      forceNewSession: true,
    };
    pendingAuthOptsRef.current = regOpts;
    try {
      const latestSettings = await getPlatformSettings({ force: true }).catch(() => platformSettings);
      const cred = await createUserWithEmailAndPassword(auth, data.email, data.password);
      await updateProfile(cred.user, { displayName: data.fullName });

      if (latestSettings.requireEmailSmtpVerification) {
        try {
          const idToken = await cred.user.getIdToken();
          const actResp = await fetch('/api/registration/send-activation', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              fullName: data.fullName,
              username: data.username,
              email: data.email,
              phone: data.phone,
              country: data.country,
              role: data.role,
            }),
          });
          const actJson = await actResp.json().catch(() => null);
          if (actJson?.previewUrl) {
            regOpts.activationPreviewUrl = String(actJson.previewUrl);
          }
        } catch {
          // Non-fatal; user can still resend from the verification screen
        }
      } else {
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Non-fatal if rate limited
        }
        if (!latestSettings.requireRegistrationApproval) {
          try {
            const idToken = await cred.user.getIdToken();
            await fetch('/api/registration/send-welcome', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                fullName: data.fullName,
                username: data.username,
                email: data.email,
                role: data.role,
              }),
            });
          } catch {
            // Non-fatal
          }
        }
      }

      return await loadAccountData(cred.user, regOpts);
    } finally {
      suppressAuthObserverRef.current = false;
      pendingAuthOptsRef.current = null;
      forceNewSessionRef.current = false;
    }
  };

  const sendResetEmail = async (email: string) => {
    await sendPasswordResetEmail(auth, email);
    try {
      await fetch('/api/auth/password-reset-notification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
    } catch {
      // Non-fatal notification
    }
  };

  const resendVerification = async (): Promise<{ previewUrl?: string; detail?: string } | void> => {
    if (!auth.currentUser) return;
    const latestSettings = await getPlatformSettings({ force: true }).catch(() => platformSettings);
    if (latestSettings.requireEmailSmtpVerification) {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/registration/send-activation', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          email: auth.currentUser.email,
          fullName: auth.currentUser.displayName || undefined,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.detail || data?.error || 'Gagal mengirim ulang email aktivasi SMTP.');
      }
      if (data?.previewUrl) {
        setRestrictedAccountNotice((prev) =>
          prev && prev.status === 'pending_email_verification'
            ? { ...prev, activationPreviewUrl: String(data.previewUrl) }
            : prev
        );
      }
      return {
        previewUrl: data?.previewUrl ? String(data.previewUrl) : undefined,
        detail: data?.detail ? String(data.detail) : undefined,
      };
    }
    await sendEmailVerification(auth.currentUser);
  };

  const clearRestriction = useCallback(() => {
    setRestrictedAccountNotice(null);
  }, []);

  const clearMaintenanceKickNotice = useCallback(() => {
    setMaintenanceKickNotice(null);
  }, []);

  const logout = async () => {
    logoutAdminPanel();
    setRestrictedAccountNotice(null);
    const activeSessionId = getCurrentDeviceSessionId();
    if (auth.currentUser && activeSessionId) {
      try {
        const idToken = await auth.currentUser.getIdToken();
        await fetch('/api/user/sessions/revoke', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ sessionId: activeSessionId }),
        });
      } catch {
        // Non-fatal
      }
    }
    rotateDeviceSessionId();
    await signOut(auth);
    setProfile(null);
    setPrivateInfo(null);
  };

  const refreshAccount = async (opts?: { keepInDashboard?: boolean }) => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      await loadAccountData(auth.currentUser, opts);
    }
    const settings = await getPlatformSettings({ force: true });
    setPlatformSettings(settings);
  };

  const cancelPendingAccountDeletion = async () => {
    if (!auth.currentUser) {
      throw new Error('Sesi autentikasi tidak ditemukan. Silakan masuk ulang.');
    }
    try {
      await cancelAccountDeletion(auth.currentUser);
      setRestrictedAccountNotice(null);
      await refreshAccount({ keepInDashboard: true });
    } catch (err) {
      await refreshAccount().catch(() => {});
      throw err;
    }
  };

  const isFirebaseAdmin = Boolean(
    firebaseUser &&
      firebaseUser.emailVerified &&
      (firebaseUser.email === ADMIN_EMAIL ||
        ((profile?.role === 'admin' || profile?.role === 'super_admin') &&
          profile?.status !== 'suspended' &&
          profile?.status !== 'banned' &&
          profile?.deletionStatus !== 'deleted'))
  );

  const isAdmin = Boolean(isFirebaseAdmin || adminPanelSession);
  const loading = !(authReady && adminSessionReady);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        privateInfo,
        platformSettings,
        detectedGeo,
        isFirebaseAdmin,
        adminPanelSession,
        isAdmin,
        restrictedAccountNotice,
        clearRestriction,
        maintenanceKickNotice,
        clearMaintenanceKickNotice,
        firestoreQuotaExceeded,
        loading,
        signInWithGoogle,
        loginWithEmail,
        registerWithEmail,
        loginAdminPanel,
        logoutAdminPanel,
        sendResetEmail,
        resendVerification,
        cancelPendingAccountDeletion,
        logout,
        refreshAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
