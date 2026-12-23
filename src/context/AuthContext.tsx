import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithRedirect,
  signInWithCredential,
  GoogleAuthProvider,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import {
  cancelAccountDeletion,
  checkAndSyncUserModerationStatus,
  completeUserProfile,
  diagnoseAndRepairUserFirestoreDoc,
  ensureUserDocuments,
  getPlatformSettings,
  getUserProfileDoc,
  precheckEmailRegistration,
  reactivatePublisherAccount,
  syncPublisherClicksAndEarnings,
  UserSyncDiagnostics,
} from '../lib/dbService';
import { extractAuthErrorMeta, formatAuthErrorMessage } from '../lib/authErrors';
import { ADMIN_EMAIL, DEFAULT_PLATFORM_SETTINGS } from '../lib/defaults';
import { getCurrentDeviceSessionId, getOrCreateDeviceSessionId, rotateDeviceSessionId } from '../lib/deviceSession';
import { syncBlockedAdsForUser } from '../lib/adFeedback';
import { useRealtimeSocket } from '../lib/useRealtimeSocket';
import {
  AccountAppealRecord,
  AccountLifecycleStatus,
  AccountSanctionRecord,
  BanType,
  PlatformSettings,
  UserPrivate,
  UserProfile,
} from '../types';

export interface AccountRestrictionInfo {
  uid: string;
  username: string;
  fullName?: string;
  email: string;
  status:
    | 'pending_email_verification'
    | 'pending'
    | 'deactivated'
    | 'suspended'
    | 'banned'
    | 'pending_deletion'
    | 'deleted';
  accountStatus?: AccountLifecycleStatus;
  deactivatedAt?: string;
  suspendDays?: number;
  suspendedAt?: string;
  suspendedUntil?: string;
  suspendedUntilMs?: number;
  banType?: BanType;
  bannedAt?: string;
  bannedUntil?: string;
  bannedUntilMs?: number;
  sanctionType?: string;
  violationCategory?: string;
  deletionRequestedAt?: string;
  scheduledDeletionAt?: string;
  scheduledDeletionMs?: number;
  deletedAt?: string;
  reason?: string;
  moderationSource?: 'admin' | 'auto_system' | '';
  activationPreviewUrl?: string;
  appealAccessToken?: string;
  activeSanction?: AccountSanctionRecord | null;
  appeals?: AccountAppealRecord[];
}

interface AuthResultInfo {
  role: UserProfile['role'];
  isAdmin: boolean;
  restricted?: AccountRestrictionInfo | null;
  needsProfileCompletion?: boolean;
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

export interface EmailVerificationDeliveryInfo {
  status: 'idle' | 'sent' | 'failed' | 'verified';
  smtpMode?: string;
  smtpHost?: string;
  smtpFrom?: string;
  recipient?: string;
  detail?: string;
  previewUrl?: string;
  lastSentAt?: string;
  smtpEmailVerified?: boolean;
  firebaseEmailVerified?: boolean;
}

export interface ResendVerificationResult {
  ok: boolean;
  alreadyVerified?: boolean;
  previewUrl?: string;
  detail?: string;
  smtpMode?: string;
  recipient?: string;
  error?: string;
}

export interface RefreshAccountResult {
  emailVerified: boolean;
  smtpEmailVerified: boolean;
  role?: UserProfile['role'];
  activeWorkspace?: UserProfile['activeWorkspace'];
  restrictedStatus?: AccountRestrictionInfo['status'] | null;
  syncError?: string;
}

export interface ProfileSyncErrorState {
  message: string;
  code?: string;
  correlationId?: string;
  retryable: boolean;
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
  setExternalRestrictionNotice: (notice: AccountRestrictionInfo | null) => void;
  maintenanceKickNotice: string | null;
  clearMaintenanceKickNotice: () => void;
  firestoreQuotaExceeded: boolean;
  emailVerificationDelivery: EmailVerificationDeliveryInfo | null;
  userSyncDiagnostics: UserSyncDiagnostics | null;
  verificationSyncError: string | null;
  profileSyncError: ProfileSyncErrorState | null;
  profileSyncBusy: boolean;
  retryProfileSync: () => Promise<AuthResultInfo | null>;
  clearProfileSyncError: () => void;
  needsProfileCompletion: boolean;
  googleRedirectCompleted: boolean;
  clearGoogleRedirectCompleted: () => void;
  loading: boolean;
  signInWithGoogle: (referredBy?: string, authMode?: 'login' | 'register', googleIdToken?: string) => Promise<AuthResultInfo | null>;
  loginWithEmail: (emailOrUsername: string, password: string) => Promise<AuthResultInfo>;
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
  completeProfile: (input: {
    fullName: string;
    username: string;
    phone: string;
    country: string;
    role: 'publisher' | 'advertiser' | 'both';
    referredBy?: string;
    termsAgreed: boolean;
  }) => Promise<AuthResultInfo>;
  loginAdminPanel: (username: string, password: string, otpCode?: string) => Promise<{ requires2FA?: boolean; message?: string }>;
  logoutAdminPanel: () => void;
  sendResetEmail: (email: string) => Promise<void>;
  resendVerification: () => Promise<ResendVerificationResult | void>;
  cancelPendingAccountDeletion: () => Promise<void>;
  reactivateDeactivatedAccount: () => Promise<void>;
  logout: () => Promise<void>;
  refreshAccount: (opts?: { keepInDashboard?: boolean }) => Promise<RefreshAccountResult | void>;
}

const ADMIN_SESSION_STORAGE_KEY = 'shortlinku_admin_session';
const LOCAL_AUTH_SESSION_STORAGE_KEY = 'shortlinku_local_auth_session';
const GOOGLE_REDIRECT_AUTH_OPTIONS_KEY = 'shortlinku_google_redirect_auth_options';

function readGoogleRedirectAuthOptions(): any {
  try {
    const raw = sessionStorage.getItem(GOOGLE_REDIRECT_AUTH_OPTIONS_KEY);
    if (!raw) return undefined;
    sessionStorage.removeItem(GOOGLE_REDIRECT_AUTH_OPTIONS_KEY);
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function clearGoogleRedirectAuthOptions() {
  try {
    sessionStorage.removeItem(GOOGLE_REDIRECT_AUTH_OPTIONS_KEY);
  } catch {
    // Ignore storage errors.
  }
}

interface StoredLocalAuthSession {
  token: string;
  uid: string;
  email: string;
  fullName: string;
}

function readStoredLocalAuthSession(): StoredLocalAuthSession | null {
  try {
    const raw = sessionStorage.getItem(LOCAL_AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.token || !parsed?.uid) return null;
    return parsed as StoredLocalAuthSession;
  } catch {
    return null;
  }
}

function writeStoredLocalAuthSession(sess: StoredLocalAuthSession | null) {
  try {
    if (sess) {
      sessionStorage.setItem(LOCAL_AUTH_SESSION_STORAGE_KEY, JSON.stringify(sess));
    } else {
      sessionStorage.removeItem(LOCAL_AUTH_SESSION_STORAGE_KEY);
    }
    window.dispatchEvent(new Event('shortlinku:local-session-changed'));
  } catch {
    // ignore storage errors
  }
}

function createVirtualLocalUser(sess: StoredLocalAuthSession): User {
  return {
    uid: sess.uid,
    email: sess.email,
    displayName: sess.fullName || sess.email.split('@')[0] || 'Pengguna',
    emailVerified: true,
    isAnonymous: false,
    providerId: 'password',
    getIdToken: async () => sess.token,
    reload: async () => {},
  } as unknown as User;
}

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
  const firestoreQuotaExceeded = false;
  const [emailVerificationDelivery, setEmailVerificationDelivery] = useState<EmailVerificationDeliveryInfo | null>(null);
  const [userSyncDiagnostics, setUserSyncDiagnostics] = useState<UserSyncDiagnostics | null>(null);
  const [verificationSyncError, setVerificationSyncError] = useState<string | null>(null);
  const [profileSyncError, setProfileSyncError] = useState<ProfileSyncErrorState | null>(null);
  const [profileSyncBusy, setProfileSyncBusy] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [adminSessionReady, setAdminSessionReady] = useState(false);
  const [googleRedirectCompleted, setGoogleRedirectCompleted] = useState(false);
  const clearGoogleRedirectCompleted = useCallback(() => {
    setGoogleRedirectCompleted(false);
  }, []);
  const pendingAuthOptsRef = useRef<any>(null);
  const lastSyncOptsRef = useRef<any>(null);
  const pendingPostRegRef = useRef<{
    uid: string;
    data: {
      fullName: string;
      username: string;
      email: string;
      password: string;
      phone: string;
      country: string;
      role: 'publisher' | 'advertiser' | 'both';
    };
    requireEmailSmtpVerification: boolean;
  } | null>(null);
  const forceNewSessionRef = useRef<boolean>(false);
  const suppressAuthObserverRef = useRef<boolean>(false);
  const activeLoadRef = useRef<Map<string, Promise<AuthResultInfo>>>(new Map());
  const refreshAccountInFlightRef = useRef<Promise<RefreshAccountResult | void> | null>(null);
  const platformSettingsRef = useRef<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  platformSettingsRef.current = platformSettings;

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

    const effectiveOpts = opts ?? pendingAuthOptsRef.current ?? readGoogleRedirectAuthOptions() ?? undefined;
    pendingAuthOptsRef.current = null;
    if (effectiveOpts) {
      lastSyncOptsRef.current = effectiveOpts;
    }

    const task = (async (): Promise<AuthResultInfo> => {
      try {
        const [{ profile: p, privateInfo: priv }, settings] = await Promise.all([
          ensureUserDocuments(user, effectiveOpts),
          getPlatformSettings(),
        ]);
        setPlatformSettings(settings);
        setProfileSyncError(null);

        const diag = await diagnoseAndRepairUserFirestoreDoc(user, effectiveOpts);
        setUserSyncDiagnostics(diag);
        if (!diag.ok && diag.error) {
          setVerificationSyncError(diag.error);
        } else {
          setVerificationSyncError(null);
        }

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

      const isPermanentlyDeleted =
        !isProtectedSuperAdmin &&
        (finalProfile.deletionStatus === 'deleted' || finalProfile.accountStatus === 'deleted');
      if (isPermanentlyDeleted) {
        const notice: AccountRestrictionInfo = {
          uid: user.uid,
          username: finalProfile.username,
          fullName: finalProfile.fullName,
          email: user.email || priv.email || '',
          status: 'deleted',
          accountStatus: 'deleted',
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
      const bannedUntilMs =
        Number(finalProfile.bannedUntilMs || 0) ||
        (finalProfile.bannedUntil ? new Date(finalProfile.bannedUntil).getTime() : 0);

      const isActiveSuspend =
        !isProtectedSuperAdmin &&
        finalProfile.status === 'suspended' &&
        (suspendedUntilMs <= 0 || nowMs < suspendedUntilMs);
      const isBanned = !isProtectedSuperAdmin && finalProfile.status === 'banned';

      if (isActiveSuspend || isBanned) {
        const notice: AccountRestrictionInfo = {
          uid: user.uid,
          username: finalProfile.username,
          fullName: finalProfile.fullName,
          email: user.email || priv.email || '',
          status: isBanned ? 'banned' : 'suspended',
          accountStatus: finalProfile.accountStatus,
          suspendDays: finalProfile.suspendDays || 7,
          suspendedAt: finalProfile.suspendedAt || '',
          suspendedUntil: finalProfile.suspendedUntil || (suspendedUntilMs ? new Date(suspendedUntilMs).toISOString() : ''),
          suspendedUntilMs: suspendedUntilMs || undefined,
          banType: finalProfile.banType === 'permanent' ? 'permanent' : 'temporary',
          bannedAt: finalProfile.bannedAt || '',
          bannedUntil: finalProfile.bannedUntil || (bannedUntilMs ? new Date(bannedUntilMs).toISOString() : ''),
          bannedUntilMs: bannedUntilMs || undefined,
          sanctionType: finalProfile.sanctionType || '',
          violationCategory: finalProfile.violationCategory || '',
          reason: finalProfile.moderationReason || '',
          moderationSource: finalProfile.moderationSource || 'admin',
          appealAccessToken: finalProfile._appealAccessToken,
          activeSanction: finalProfile._activeSanction ?? null,
          appeals: finalProfile._appeals ?? [],
        };
        setRestrictedAccountNotice(notice);
        setProfile(null);
        setPrivateInfo(null);
        await signOut(auth).catch(() => {});
        return { role: finalProfile.role, isAdmin: false, restricted: notice };
      }

      const isDeactivated = !isProtectedSuperAdmin && finalProfile.accountStatus === 'deactivated';
      if (isDeactivated) {
        const notice: AccountRestrictionInfo = {
          uid: user.uid,
          username: finalProfile.username,
          fullName: finalProfile.fullName,
          email: user.email || priv.email || '',
          status: 'deactivated',
          accountStatus: 'deactivated',
          deactivatedAt: finalProfile.deactivatedAt || '',
          reason:
            'Akun Anda saat ini dinonaktifkan sementara. Seluruh saldo, tautan, website, dan data tetap aman dan dapat diaktifkan kembali kapan saja.',
        };
        setRestrictedAccountNotice(notice);
        setProfile(finalProfile);
        setPrivateInfo(priv);
        return { role: finalProfile.role, isAdmin: false, restricted: notice };
      }

      const firebaseEmailVerified = Boolean(isProtectedSuperAdmin || user.emailVerified || finalProfile.emailVerified);
      let smtpEmailVerified = Boolean(isProtectedSuperAdmin || finalProfile.smtpEmailVerified);
      let isEmailAccessVerified = Boolean(
        isProtectedSuperAdmin ||
          firebaseEmailVerified ||
          smtpEmailVerified ||
          finalProfile.emailVerifiedAt
      );
      if (!isProtectedSuperAdmin && !user.emailVerified) {
        try {
          const idToken = await user.getIdToken();
          const statusRes = await fetch('/api/registration/activation-status', {
            headers: { Authorization: `Bearer ${idToken}` },
            cache: 'no-store',
          });
          if (statusRes.ok) {
            const statusJson = await statusRes.json().catch(() => null);
            if (statusJson?.smtpEmailVerified) {
              smtpEmailVerified = true;
            }
            if (
              statusJson?.isVerified ||
              statusJson?.smtpEmailVerified ||
              statusJson?.emailVerified ||
              statusJson?.firebaseEmailVerified
            ) {
              isEmailAccessVerified = true;
            }
            const nextDeliveryStatus: EmailVerificationDeliveryInfo['status'] = isEmailAccessVerified
              ? 'verified'
              : statusJson?.lastDeliveryStatus === 'failed'
              ? 'failed'
              : statusJson?.lastDeliveryStatus === 'sent'
              ? 'sent'
              : 'idle';
            setEmailVerificationDelivery((prev) => ({
              status: nextDeliveryStatus,
              smtpMode: statusJson?.lastDeliverySmtpMode || statusJson?.smtpStatus?.mode || prev?.smtpMode,
              smtpHost: statusJson?.smtpStatus?.host || prev?.smtpHost,
              smtpFrom: statusJson?.smtpStatus?.from || prev?.smtpFrom,
              recipient: statusJson?.email || user.email || prev?.recipient,
              detail: statusJson?.lastDeliveryDetail || prev?.detail,
              previewUrl:
                effectiveOpts?.activationPreviewUrl ||
                statusJson?.lastDeliveryPreviewUrl ||
                prev?.previewUrl,
              lastSentAt: statusJson?.lastActivationSentAt || prev?.lastSentAt,
              smtpEmailVerified,
              firebaseEmailVerified: Boolean(user.emailVerified),
            }));
          }
        } catch {
          // Keep fallback value if network request fails temporarily
        }
      } else {
        setEmailVerificationDelivery({
          status: 'verified',
          recipient: user.email || priv.email || '',
          smtpEmailVerified: Boolean(isProtectedSuperAdmin || smtpEmailVerified),
          firebaseEmailVerified: Boolean(user.emailVerified),
        });
      }

      if (
        finalProfile.emailVerified !== firebaseEmailVerified ||
        finalProfile.smtpEmailVerified !== smtpEmailVerified
      ) {
        finalProfile = {
          ...finalProfile,
          emailVerified: firebaseEmailVerified,
          smtpEmailVerified,
        };
      }

      if (settings.requireEmailSmtpVerification && !isProtectedSuperAdmin && !user.emailVerified) {
        if (!isEmailAccessVerified) {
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
        (finalProfile.scheduledDeletionAt ? new Date(finalProfile.scheduledDeletionAt).getTime() : 0) ||
        (finalProfile.deletionScheduledAt ? new Date(finalProfile.deletionScheduledAt).getTime() : 0);
      const isPendingDeletion =
        !isProtectedSuperAdmin &&
        (finalProfile.deletionStatus === 'pending_deletion' || finalProfile.accountStatus === 'deletion_pending');

      if (isPendingDeletion && !effectiveOpts?.keepInDashboard) {
        const notice: AccountRestrictionInfo = {
          uid: user.uid,
          username: finalProfile.username,
          fullName: finalProfile.fullName,
          email: user.email || priv.email || '',
          status: 'pending_deletion',
          accountStatus: 'deletion_pending',
          deletionRequestedAt: finalProfile.deletionRequestedAt || '',
          scheduledDeletionAt:
            finalProfile.scheduledDeletionAt ||
            finalProfile.deletionScheduledAt ||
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

      if (isEmailAccessVerified) {
        try {
          const syncRes = await syncPublisherClicksAndEarnings(user.uid);
          if (syncRes.addedEarnings > 0) {
            const fresh = await getUserProfileDoc(user.uid);
            if (fresh) finalProfile = fresh;
          }
        } catch {
          // Non-fatal
        }
      }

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
        // Non-fatal
      }

      const syncedProfile: UserProfile = {
        ...finalProfile,
        email: finalProfile.email || user.email || priv.email || '',
        emailVerified: firebaseEmailVerified,
        smtpEmailVerified,
      };
      const syncedPrivate: UserPrivate = {
        ...priv,
        email: priv.email || user.email || '',
        emailVerified: isEmailAccessVerified,
      };
      setProfile(syncedProfile);
      setPrivateInfo(syncedPrivate);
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
      const profileIncomplete = Boolean(
        !userIsAdmin &&
          !isProtectedSuperAdmin &&
          !syncedProfile.profileCompleted
      );
      return {
        role: finalProfile.role,
        isAdmin: userIsAdmin,
        restricted: null,
        needsProfileCompletion: profileIncomplete,
      };
      } catch (err: any) {
        const meta = extractAuthErrorMeta(err);
        if (!effectiveOpts?.keepInDashboard) {
          setProfile(null);
          setPrivateInfo(null);
          setProfileSyncError({
            message: formatAuthErrorMessage(err, effectiveOpts?.authMode === 'register' ? 'register' : 'login'),
            code: meta.code ? meta.code.toUpperCase() : undefined,
            correlationId: meta.correlationId,
            retryable: meta.retryable,
          });
        }
        throw err;
      }
    })();

    activeLoadRef.current.set(user.uid, task);
    try {
      return await task;
    } finally {
      activeLoadRef.current.delete(user.uid);
    }
  }, []);

  useRealtimeSocket('public', (evt) => {
    if (evt?.type === 'settings:updated' || evt?.type === 'theme:updated') {
      void getPlatformSettings({ force: true }).then(setPlatformSettings).catch(() => {});
    }
  });

  useEffect(() => {
    getPlatformSettings().then(setPlatformSettings).catch(() => {});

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

    let redirectAuthErrorCaptured = false;

    // Selesaikan pemeriksaan hasil redirect sebelum observer memuat akun.
    const redirectResultPromise = getRedirectResult(auth)
      .then((redirectCred) => {
        if (redirectCred?.user) {
          redirectAuthErrorCaptured = false;
          setFirebaseUser(redirectCred.user);
          return redirectCred.user;
        }
        return null;
      })
      .catch((redirectErr) => {
        clearGoogleRedirectAuthOptions();
        redirectAuthErrorCaptured = true;
        const msg = formatAuthErrorMessage(redirectErr, 'google');
        const meta = extractAuthErrorMeta(redirectErr);
        setProfileSyncError({
          message: msg,
          code: meta.code ? meta.code.toUpperCase() : undefined,
          correlationId: meta.correlationId,
          retryable: meta.retryable,
        });
        return null;
      });

    const unsub = onAuthStateChanged(auth, async (user) => {
      try {
        await redirectResultPromise;

        // Gunakan sesi Firebase terbaru, bukan event pengguna yang mungkin lama.
        const activeUser = auth.currentUser;

        if (activeUser) {
          redirectAuthErrorCaptured = false;
          writeStoredLocalAuthSession(null);
          setFirebaseUser(activeUser);

          if (!suppressAuthObserverRef.current) {
            try {
              const redirectOpts = readGoogleRedirectAuthOptions();
              const authResult = await loadAccountData(activeUser, redirectOpts);

              if (
                redirectOpts?.forceNewSession === true &&
                (redirectOpts?.authMode === 'login' || redirectOpts?.authMode === 'register') &&
                authResult?.restricted == null &&
                auth.currentUser?.uid === activeUser.uid
              ) {
                setGoogleRedirectCompleted(true);
              }
            } catch (err) {
              console.error('Failed loading account data:', err);
            }
          }
        } else {
          const localSess = readStoredLocalAuthSession();

          if (localSess) {
            const virtualUser = createVirtualLocalUser(localSess);
            setFirebaseUser(virtualUser);

            if (!suppressAuthObserverRef.current) {
              try {
                await loadAccountData(virtualUser);
              } catch (err) {
                console.error('Failed loading local session account data:', err);
              }
            }
          } else {
            setFirebaseUser(null);
            setProfile(null);
            setPrivateInfo(null);
            setEmailVerificationDelivery(null);
            setUserSyncDiagnostics(null);
            setVerificationSyncError(null);

            if (!redirectAuthErrorCaptured) {
              setProfileSyncError(null);
            }
          }
        }
      } finally {
        setAuthReady(true);
      }
    });
    return () => {
      unsub();
    };
  }, [loadAccountData]);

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
      window.dispatchEvent(new Event('shortlinku:admin-session-changed'));
    } catch {
      // ignore
    }
    return { requires2FA: false };
  };

  const logoutAdminPanel = () => {
    setAdminPanelSession(null);
    try {
      sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
      window.dispatchEvent(new Event('shortlinku:admin-session-changed'));
    } catch {
      // ignore
    }
  };

  const signInWithGoogle = async (
    referredBy?: string,
    authMode: 'login' | 'register' = 'login',
    googleIdToken?: string
  ): Promise<AuthResultInfo | null> => {
    const latestSettings = await getPlatformSettings({ force: true }).catch(() => platformSettings);
    setPlatformSettings(latestSettings);
    if (authMode === 'register' && latestSettings.authGoogleRegisterEnabled === false) {
      const err: any = new Error('Pendaftaran akun baru menggunakan Google sedang dinonaktifkan oleh administrator.');
      err.code = 'AUTH_GOOGLE_REGISTER_DISABLED';
      throw err;
    }
    if (authMode === 'login' && latestSettings.authGoogleLoginEnabled === false) {
      const err: any = new Error('Login menggunakan Google sedang dinonaktifkan oleh administrator.');
      err.code = 'AUTH_GOOGLE_LOGIN_DISABLED';
      throw err;
    }

    rotateDeviceSessionId();
    forceNewSessionRef.current = true;
    suppressAuthObserverRef.current = true;
    const googleOpts = {
      ...(referredBy ? { referredBy } : {}),
      forceNewSession: true,
      authMode,
    };
    pendingAuthOptsRef.current = googleOpts;
    lastSyncOptsRef.current = googleOpts;
    try {
      let cred;
      if (googleIdToken) {
        cred = await signInWithCredential(auth, GoogleAuthProvider.credential(googleIdToken));
      } else {
        // Simpan opsi karena halaman akan berpindah ke Google dan kembali.
        try {
          sessionStorage.setItem(
            GOOGLE_REDIRECT_AUTH_OPTIONS_KEY,
            JSON.stringify(googleOpts)
          );
        } catch {
          throw new Error('Browser tidak dapat menyimpan sesi login Google. Aktifkan penyimpanan situs lalu coba lagi.');
        }

        // Redirect langsung untuk menghindari popup blocker browser.
        try {
          await signInWithRedirect(auth, googleAuthProvider);
        } catch (redirectErr) {
          clearGoogleRedirectAuthOptions();
          throw redirectErr;
        }
        return null;
      }
      try {
        return await loadAccountData(cred.user, googleOpts);
      } catch (err: any) {
        const code = String(err?.code || '').toUpperCase();
        const isNonRetryableRejection =
          code.startsWith('AUTH_') ||
          code === 'EMAIL_ACCOUNT_CONFLICT' ||
          code === 'OAUTH_IDENTITY_MISMATCH' ||
          code === 'OAUTH_IDENTITY_CONFLICT';
        if (isNonRetryableRejection) {
          setProfile(null);
          setPrivateInfo(null);
          setProfileSyncError(null);
          await signOut(auth).catch(() => {});
        }
        throw err;
      }
    } finally {
      suppressAuthObserverRef.current = false;
      pendingAuthOptsRef.current = null;
      forceNewSessionRef.current = false;
    }
  };

  const resolveUsernameToEmail = async (username: string): Promise<string> => {
    const cleanUser = String(username || '').trim();
    if (!cleanUser || cleanUser.length < 2) {
      const err: any = new Error('Email/username atau kata sandi tidak sesuai. Silakan periksa kembali dan coba lagi.');
      err.code = 'auth/invalid-credential';
      throw err;
    }
    const res = await fetch('/api/auth/resolve-username', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: cleanUser }),
    }).catch(() => null);

    if (!res) {
      const err: any = new Error('Gagal terhubung ke server autentikasi.');
      err.code = 'NETWORK_ERROR';
      err.retryable = true;
      throw err;
    }

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const isServerOrSyncFailure = res.status >= 500 || Boolean(data?.retryable);
      const err: any = new Error(
        data?.error ||
          (isServerOrSyncFailure
            ? 'Gagal menyinkronkan profil pengguna dengan database.'
            : 'Email/username atau kata sandi tidak sesuai. Silakan periksa kembali dan coba lagi.')
      );
      if (data?.code) err.code = data.code;
      else if (isServerOrSyncFailure) err.code = 'PROFILE_SYNC_FAILED';
      else err.code = 'auth/invalid-credential';
      err.status = res.status;
      err.retryable = isServerOrSyncFailure;
      if (data?.correlationId) err.correlationId = data.correlationId;
      throw err;
    }

    if (!data?.ok || !data?.email) {
      const err: any = new Error('Email/username atau kata sandi tidak sesuai. Silakan periksa kembali dan coba lagi.');
      err.code = 'auth/invalid-credential';
      throw err;
    }

    return String(data.email).trim().toLowerCase();
  };

  const loginWithEmail = async (emailOrUsername: string, password: string): Promise<AuthResultInfo> => {
    const latestSettings = await getPlatformSettings({ force: true }).catch(() => platformSettings);
    setPlatformSettings(latestSettings);
    if (latestSettings.authEmailLoginEnabled === false) {
      const err: any = new Error('Login menggunakan email dan kata sandi sedang dinonaktifkan oleh administrator.');
      err.code = 'AUTH_EMAIL_LOGIN_DISABLED';
      throw err;
    }

    const rawIdentifier = String(emailOrUsername || '').trim();
    let effectiveEmail = rawIdentifier.toLowerCase();
    if (!effectiveEmail.includes('@')) {
      effectiveEmail = await resolveUsernameToEmail(rawIdentifier);
    }

    rotateDeviceSessionId();
    forceNewSessionRef.current = true;
    suppressAuthObserverRef.current = true;
    const loginOpts = { forceNewSession: true, authMode: 'login' as const };
    pendingAuthOptsRef.current = loginOpts;
    lastSyncOptsRef.current = loginOpts;
    try {
      const preRes = await fetch('/api/auth/login-precheck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: effectiveEmail, password, identifier: rawIdentifier }),
      }).catch(() => null);

      if (preRes) {
        const preData = await preRes.json().catch(() => null);
        if (!preRes.ok) {
          const isServerOrSyncFailure = preRes.status >= 500 || Boolean(preData?.retryable);
          const err: any = new Error(
            preData?.error ||
              (isServerOrSyncFailure
                ? 'Gagal menyinkronkan profil pengguna dengan database.'
                : 'Email/username atau kata sandi salah.')
          );
          if (preData?.code) err.code = preData.code;
          else if (isServerOrSyncFailure) err.code = 'PROFILE_SYNC_FAILED';
          err.status = preRes.status;
          err.retryable = isServerOrSyncFailure;
          if (preData?.correlationId) err.correlationId = preData.correlationId;
          throw err;
        }
        if (preData?.mode === 'local_session' && preData?.token && preData?.user?.uid) {
          await signOut(auth).catch(() => {});
          const sess: StoredLocalAuthSession = {
            token: String(preData.token),
            uid: String(preData.user.uid),
            email: String(preData.user.email || effectiveEmail),
            fullName: String(preData.user.fullName || ''),
          };
          writeStoredLocalAuthSession(sess);
          const virtualUser = createVirtualLocalUser(sess);
          setFirebaseUser(virtualUser);
          return await loadAccountData(virtualUser, { forceNewSession: true, authMode: 'login' });
        }
      }

      writeStoredLocalAuthSession(null);
      const cred = await signInWithEmailAndPassword(auth, effectiveEmail, password);
      try {
        const idToken = await cred.user.getIdToken();
        void fetch('/api/auth/register-credentials', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({ password }),
        }).catch(() => {});
      } catch {
        // Non-fatal sync
      }
      try {
        return await loadAccountData(cred.user, { forceNewSession: true, authMode: 'login' });
      } catch (err: any) {
        const code = String(err?.code || '').toUpperCase();
        const isNonRetryableRejection =
          code.startsWith('AUTH_') ||
          code === 'EMAIL_ACCOUNT_CONFLICT' ||
          code === 'OAUTH_IDENTITY_MISMATCH' ||
          code === 'OAUTH_IDENTITY_CONFLICT';
        if (isNonRetryableRejection) {
          setProfile(null);
          setPrivateInfo(null);
          setProfileSyncError(null);
          await signOut(auth).catch(() => {});
        }
        throw err;
      }
    } finally {
      suppressAuthObserverRef.current = false;
      pendingAuthOptsRef.current = null;
      forceNewSessionRef.current = false;
    }
  };

  const finalizeEmailRegistrationPostSync = async (
    user: User,
    data: {
      fullName: string;
      username: string;
      email: string;
      password: string;
      phone: string;
      country: string;
      role: 'publisher' | 'advertiser' | 'both';
    },
    requireEmailSmtpVerification: boolean
  ) => {
    try {
      const idToken = await user.getIdToken(true);
      await fetch('/api/auth/register-credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ password: data.password, isRegistration: true }),
      }).catch(() => {});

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
          isRegistration: true,
        }),
      });
      const actJson = await actResp.json().catch(() => null);
      if (actResp.ok && actJson?.ok) {
        const previewUrl = actJson?.previewUrl ? String(actJson.previewUrl) : undefined;
        setEmailVerificationDelivery({
          status: 'sent',
          smtpMode: actJson?.smtpMode,
          smtpHost: actJson?.smtpHost,
          smtpFrom: actJson?.smtpFrom,
          recipient: actJson?.recipient || data.email,
          detail: actJson?.detail,
          previewUrl,
          lastSentAt: new Date().toISOString(),
          smtpEmailVerified: Boolean(actJson?.smtpEmailVerified),
          firebaseEmailVerified: Boolean(user.emailVerified),
        });
        setVerificationSyncError(null);
        if (previewUrl) {
          setRestrictedAccountNotice((prev) =>
            prev && prev.status === 'pending_email_verification'
              ? { ...prev, activationPreviewUrl: previewUrl }
              : prev
          );
        }
      } else {
        const errDetail = actJson?.detail || actJson?.error || 'Gagal mengirim email aktivasi SMTP.';
        setEmailVerificationDelivery({
          status: 'failed',
          smtpMode: actJson?.smtpMode,
          smtpHost: actJson?.smtpHost,
          recipient: data.email,
          detail: errDetail,
          smtpEmailVerified: false,
          firebaseEmailVerified: false,
        });
        setVerificationSyncError(errDetail);
      }
    } catch (smtpErr: any) {
      const msg = smtpErr?.message || 'Koneksi ke layanan SMTP backend gagal saat mengirim aktivasi.';
      setEmailVerificationDelivery({
        status: 'failed',
        recipient: data.email,
        detail: msg,
        smtpEmailVerified: false,
        firebaseEmailVerified: false,
      });
      setVerificationSyncError(msg);
    }

    if (!requireEmailSmtpVerification) {
      try {
        await sendEmailVerification(user);
      } catch {
        // Non-fatal
      }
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
    const latestSettings = await getPlatformSettings({ force: true }).catch(() => platformSettings);
    setPlatformSettings(latestSettings);
    if (latestSettings.authEmailRegisterEnabled === false) {
      const err: any = new Error('Pendaftaran menggunakan email dan kata sandi sedang dinonaktifkan oleh administrator.');
      err.code = 'AUTH_EMAIL_REGISTER_DISABLED';
      throw err;
    }

    // 1. Validate fullName, phone, role, username & email uniqueness in Neon PostgreSQL BEFORE creating Firebase Auth user
    await precheckEmailRegistration({
      email: data.email,
      username: data.username,
      fullName: data.fullName,
      phone: data.phone,
      role: data.role,
    });

    rotateDeviceSessionId();
    forceNewSessionRef.current = true;
    suppressAuthObserverRef.current = true;
    writeStoredLocalAuthSession(null);
    const regOpts: any = {
      fullName: data.fullName,
      username: data.username,
      phone: data.phone,
      country: data.country,
      role: data.role,
      referredBy: data.referredBy,
      forceNewSession: true,
      authMode: 'register',
    };
    pendingAuthOptsRef.current = regOpts;
    lastSyncOptsRef.current = regOpts;
    try {
      // 2. Create Firebase Auth user
      const cred = await createUserWithEmailAndPassword(auth, data.email, data.password);
      await updateProfile(cred.user, { displayName: data.fullName });

      pendingPostRegRef.current = {
        uid: cred.user.uid,
        data: {
          fullName: data.fullName,
          username: data.username,
          email: data.email,
          password: data.password,
          phone: data.phone,
          country: data.country,
          role: data.role,
        },
        requireEmailSmtpVerification: Boolean(latestSettings.requireEmailSmtpVerification),
      };

      // 3. Persist authoritative Neon PostgreSQL user row FIRST (never partial)
      let syncResult: AuthResultInfo;
      try {
        syncResult = await loadAccountData(cred.user, regOpts);
      } catch (syncErr: any) {
        const meta = extractAuthErrorMeta(syncErr);
        const isHardRejection =
          meta.code.startsWith('auth_') ||
          meta.code === 'username_taken' ||
          meta.code === 'invalid_username' ||
          meta.code === 'email_account_conflict' ||
          meta.code === 'email_already_registered' ||
          (!meta.retryable && meta.status >= 400 && meta.status < 500);
        if (isHardRejection) {
          pendingPostRegRef.current = null;
          setProfile(null);
          setPrivateInfo(null);
          setProfileSyncError(null);
          await cred.user.delete().catch(() => signOut(auth).catch(() => {}));
        }
        throw syncErr;
      }

      // 4. Sync password credential fallback & trigger SMTP activation link cleanly
      pendingPostRegRef.current = null;
      await finalizeEmailRegistrationPostSync(
        cred.user,
        {
          fullName: data.fullName,
          username: data.username,
          email: data.email,
          password: data.password,
          phone: data.phone,
          country: data.country,
          role: data.role,
        },
        Boolean(latestSettings.requireEmailSmtpVerification)
      );

      return syncResult;
    } finally {
      suppressAuthObserverRef.current = false;
      pendingAuthOptsRef.current = null;
      forceNewSessionRef.current = false;
    }
  };

  const sendResetEmail = async (email: string) => {
    const resp = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error || 'Gagal mengirim tautan reset kata sandi.');
    }
  };

  const resendVerification = async (): Promise<ResendVerificationResult | void> => {
    if (!auth.currentUser) {
      throw new Error('Sesi pengguna tidak ditemukan. Silakan masuk ulang.');
    }
    await auth.currentUser.reload().catch(() => {});
    const idToken = await auth.currentUser.getIdToken(true);

    const resp = await fetch('/api/registration/send-activation', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        email: auth.currentUser.email,
        fullName: profile?.fullName || auth.currentUser.displayName || undefined,
        username: profile?.username || undefined,
        role: profile?.role || undefined,
      }),
    });
    const data = await resp.json().catch(() => null);

    if (resp.ok && data?.alreadyVerified) {
      setVerificationSyncError(null);
      setEmailVerificationDelivery({
        status: 'verified',
        recipient: data?.recipient || auth.currentUser.email || '',
        detail: 'Email Anda sudah terverifikasi sebelumnya.',
        smtpEmailVerified: true,
        firebaseEmailVerified: Boolean(auth.currentUser.emailVerified),
      });
      await refreshAccount();
      return {
        ok: true,
        alreadyVerified: true,
        detail: 'Email akun Anda sudah aktif dan terverifikasi. Mengarahkan ke dashboard...',
        recipient: data?.recipient || auth.currentUser.email || undefined,
      };
    }

    let firebaseFallbackError = '';
    if (!auth.currentUser.emailVerified && !platformSettings.requireEmailSmtpVerification) {
      try {
        await sendEmailVerification(auth.currentUser);
      } catch (fbErr: any) {
        firebaseFallbackError = fbErr?.message || fbErr?.code || '';
      }
    }

    if (!resp.ok || !data?.ok) {
      const errDetail =
        data?.detail ||
        data?.error ||
        (firebaseFallbackError
          ? `SMTP & Firebase verifikasi gagal: ${firebaseFallbackError}`
          : 'Gagal mengirim ulang email verifikasi melalui SMTP.');
      setEmailVerificationDelivery((prev) => ({
        ...(prev || {}),
        status: 'failed',
        recipient: auth.currentUser?.email || prev?.recipient,
        detail: errDetail,
        smtpMode: data?.smtpMode || prev?.smtpMode,
        smtpHost: data?.smtpHost || prev?.smtpHost,
      }));
      setVerificationSyncError(errDetail);
      throw new Error(errDetail);
    }

    const previewUrl = data?.previewUrl ? String(data.previewUrl) : undefined;
    const detail = data?.detail
      ? String(data.detail)
      : `Email aktivasi berhasil dikirim ke ${data?.recipient || auth.currentUser.email}.`;

    setVerificationSyncError(null);
    setEmailVerificationDelivery({
      status: 'sent',
      smtpMode: data?.smtpMode,
      smtpHost: data?.smtpHost,
      smtpFrom: data?.smtpFrom,
      recipient: data?.recipient || auth.currentUser.email || '',
      detail,
      previewUrl,
      lastSentAt: new Date().toISOString(),
      smtpEmailVerified: Boolean(data?.smtpEmailVerified),
      firebaseEmailVerified: Boolean(auth.currentUser.emailVerified),
    });

    if (previewUrl) {
      setRestrictedAccountNotice((prev) =>
        prev && prev.status === 'pending_email_verification'
          ? { ...prev, activationPreviewUrl: previewUrl }
          : prev
      );
    }

    return {
      ok: true,
      previewUrl,
      detail,
      smtpMode: data?.smtpMode,
      recipient: data?.recipient || auth.currentUser.email || undefined,
    };
  };

  const clearRestriction = useCallback(() => {
    setRestrictedAccountNotice(null);
  }, []);

  const clearMaintenanceKickNotice = useCallback(() => {
    setMaintenanceKickNotice(null);
  }, []);

  const getActiveUser = useCallback((): User | null => {
    if (auth.currentUser) return auth.currentUser;
    if (firebaseUser) return firebaseUser;
    const localSess = readStoredLocalAuthSession();
    return localSess ? createVirtualLocalUser(localSess) : null;
  }, [firebaseUser]);

  const clearProfileSyncError = useCallback(() => {
    setProfileSyncError(null);
  }, []);

  const retryProfileSync = useCallback(async (): Promise<AuthResultInfo | null> => {
    const activeUser = getActiveUser();
    if (!activeUser) {
      setProfileSyncError(null);
      return null;
    }
    setProfileSyncBusy(true);
    try {
      await activeUser.reload().catch(() => {});
      const syncResult = await loadAccountData(
        activeUser,
        lastSyncOptsRef.current || { authMode: 'session_restore' }
      );
      const pendingPostReg = pendingPostRegRef.current;
      if (pendingPostReg && pendingPostReg.uid === activeUser.uid) {
        pendingPostRegRef.current = null;
        await finalizeEmailRegistrationPostSync(
          activeUser,
          pendingPostReg.data,
          pendingPostReg.requireEmailSmtpVerification
        );
      }
      return syncResult;
    } catch {
      return null;
    } finally {
      setProfileSyncBusy(false);
    }
  }, [getActiveUser, loadAccountData]);

  const logout = async () => {
    clearGoogleRedirectAuthOptions();
    logoutAdminPanel();
    pendingPostRegRef.current = null;
    lastSyncOptsRef.current = null;
    setRestrictedAccountNotice(null);
    setEmailVerificationDelivery(null);
    setUserSyncDiagnostics(null);
    setVerificationSyncError(null);
    setProfileSyncError(null);
    const activeSessionId = getCurrentDeviceSessionId();
    const activeUser = getActiveUser();
    if (activeUser && activeSessionId) {
      try {
        const idToken = await activeUser.getIdToken();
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
    writeStoredLocalAuthSession(null);
    rotateDeviceSessionId();
    await signOut(auth).catch(() => {});
    setFirebaseUser(null);
    setProfile(null);
    setPrivateInfo(null);
  };

  const refreshAccount = useCallback(
    async (opts?: { keepInDashboard?: boolean }): Promise<RefreshAccountResult | void> => {
      if (refreshAccountInFlightRef.current) {
        return refreshAccountInFlightRef.current;
      }

      const task = (async (): Promise<RefreshAccountResult | void> => {
        let emailVerified = false;
        let smtpEmailVerified = false;
        let role: UserProfile['role'] | undefined;
        let activeWorkspace: UserProfile['activeWorkspace'] | undefined;
        let restrictedStatus: AccountRestrictionInfo['status'] | null = null;
        let syncError: string | undefined;

        const activeUser = getActiveUser();
        if (activeUser) {
          try {
            await activeUser.reload().catch(() => {});
            const freshToken = await activeUser.getIdToken(true);
            emailVerified = Boolean(activeUser.emailVerified);

            const stRes = await fetch('/api/registration/activation-status', {
              headers: { Authorization: `Bearer ${freshToken}` },
              cache: 'no-store',
            }).catch(() => null);
            if (stRes && stRes.ok) {
              const stJson = await stRes.json().catch(() => null);
              smtpEmailVerified = Boolean(
                emailVerified ||
                  stJson?.smtpEmailVerified ||
                  stJson?.emailVerified ||
                  stJson?.firebaseEmailVerified
              );
              if (stJson?.role) role = stJson.role as UserProfile['role'];
              if (stJson?.activeWorkspace) {
                activeWorkspace = stJson.activeWorkspace as UserProfile['activeWorkspace'];
              }
            }

            const loadRes = await loadAccountData(activeUser, {
              ...(opts || {}),
              keepInDashboard: opts?.keepInDashboard,
            });
            if (loadRes?.role) role = loadRes.role;
            restrictedStatus = loadRes?.restricted?.status ?? null;
            if (!loadRes?.restricted) {
              smtpEmailVerified = true;
            }
            const latestProf = await getUserProfileDoc(activeUser.uid).catch(() => null);
            if (latestProf) {
              if (latestProf.role) role = latestProf.role;
              if (latestProf.activeWorkspace) activeWorkspace = latestProf.activeWorkspace;
              if (latestProf.smtpEmailVerified || latestProf.emailVerified) {
                smtpEmailVerified = true;
              }
            }
          } catch (err: any) {
            const msg = err?.message || 'Gagal menyinkronkan ulang status verifikasi akun.';
            syncError = msg;
            setVerificationSyncError(msg);
          }
        }
        const settings = await getPlatformSettings({ force: true }).catch(
          () => platformSettingsRef.current
        );
        try {
          if (JSON.stringify(settings) !== JSON.stringify(platformSettingsRef.current)) {
            setPlatformSettings(settings);
          }
        } catch {
          setPlatformSettings(settings);
        }
        return { emailVerified, smtpEmailVerified, role, activeWorkspace, restrictedStatus, syncError };
      })();

      refreshAccountInFlightRef.current = task;
      try {
        return await task;
      } finally {
        refreshAccountInFlightRef.current = null;
      }
    },
    [getActiveUser, loadAccountData]
  );

  const cancelPendingAccountDeletion = async () => {
    const activeUser = getActiveUser();
    if (!activeUser) {
      throw new Error('Sesi autentikasi tidak ditemukan. Silakan masuk ulang.');
    }
    try {
      await cancelAccountDeletion(activeUser);
      setRestrictedAccountNotice(null);
      await refreshAccount({ keepInDashboard: true });
    } catch (err) {
      await refreshAccount().catch(() => {});
      throw err;
    }
  };

  const reactivateDeactivatedAccount = async () => {
    const activeUser = getActiveUser();
    if (!activeUser) {
      throw new Error('Sesi autentikasi tidak ditemukan. Silakan masuk ulang.');
    }
    try {
      await reactivatePublisherAccount(activeUser);
      setRestrictedAccountNotice(null);
      await refreshAccount({ keepInDashboard: true });
    } catch (err) {
      await refreshAccount().catch(() => {});
      throw err;
    }
  };

  const completeProfile = async (input: {
    fullName: string;
    username: string;
    phone: string;
    country: string;
    role: 'publisher' | 'advertiser' | 'both';
    referredBy?: string;
    termsAgreed: boolean;
  }): Promise<AuthResultInfo> => {
    const activeUser = getActiveUser();
    if (!activeUser) {
      throw new Error('Sesi autentikasi tidak ditemukan. Silakan masuk ulang.');
    }
    const updatedProfile = await completeUserProfile(activeUser, input);
    setProfile(updatedProfile);
    setPrivateInfo((prev) => ({
      ...(prev || { uid: activeUser.uid, email: updatedProfile.email || activeUser.email || '' }),
      phone: updatedProfile.phone || input.phone,
      country: updatedProfile.country || input.country,
      emailVerified: Boolean(updatedProfile.emailVerified || activeUser.emailVerified),
      updatedAt: updatedProfile.updatedAt || new Date().toISOString(),
    }));
    const userIsAdmin = Boolean(
      activeUser.emailVerified &&
        (activeUser.email === ADMIN_EMAIL ||
          updatedProfile.role === 'admin' ||
          updatedProfile.role === 'super_admin')
    );
    return {
      role: updatedProfile.role,
      isAdmin: userIsAdmin,
      restricted: null,
      needsProfileCompletion: false,
    };
  };

  const isFirebaseAdmin = Boolean(
    firebaseUser &&
      firebaseUser.emailVerified &&
      (firebaseUser.email === ADMIN_EMAIL ||
        ((profile?.role === 'admin' || profile?.role === 'super_admin') &&
          profile?.status !== 'suspended' &&
          profile?.status !== 'banned' &&
          profile?.deletionStatus !== 'deleted' &&
          profile?.accountStatus !== 'deleted'))
  );

  const isAdmin = Boolean(isFirebaseAdmin || adminPanelSession);
  const needsProfileCompletion = Boolean(
    firebaseUser &&
      profile &&
      !isAdmin &&
      !isFirebaseAdmin &&
      firebaseUser.email !== ADMIN_EMAIL &&
      profile.role !== 'admin' &&
      profile.role !== 'super_admin' &&
      !profile.profileCompleted
  );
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
        setExternalRestrictionNotice: setRestrictedAccountNotice,
        maintenanceKickNotice,
        clearMaintenanceKickNotice,
        firestoreQuotaExceeded,
        emailVerificationDelivery,
        userSyncDiagnostics,
        verificationSyncError,
        profileSyncError,
        profileSyncBusy,
        retryProfileSync,
        clearProfileSyncError,
        needsProfileCompletion,
        googleRedirectCompleted,
        clearGoogleRedirectCompleted,
        loading,
        signInWithGoogle,
        loginWithEmail,
        registerWithEmail,
        completeProfile,
        loginAdminPanel,
        logoutAdminPanel,
        sendResetEmail,
        resendVerification,
        cancelPendingAccountDeletion,
        reactivateDeactivatedAccount,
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
