/**
 * Pure frontend Firebase configuration resolver with fail-closed staging isolation.
 * Separated from src/lib/firebase.ts so build tooling (vite.config.ts) and Node unit
 * tests can validate configuration without initializing browser Firebase SDKs.
 */

export interface RawFirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

export interface FirebaseFrontendEnv {
  APP_RUNTIME_ENV?: string;
  VITE_APP_RUNTIME_ENV?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_STORAGE_BUCKET?: string;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_FIRESTORE_DATABASE_ID?: string;
  VITE_GOOGLE_OAUTH_CLIENT_ID?: string;
}

export const REQUIRED_STAGING_FIREBASE_ENV_VARS = [
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_FIREBASE_FIRESTORE_DATABASE_ID',
  'VITE_GOOGLE_OAUTH_CLIENT_ID',
] as const;

export interface ResolvedFrontendFirebaseConfig {
  isStaging: boolean;
  runtimeEnv: string;
  firebaseConfig: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket: string;
    messagingSenderId: string;
    appId: string;
    firestoreDatabaseId: string;
    measurementId?: string;
    oAuthClientId?: string;
    recaptchaSiteKey?: string;
  };
  googleOAuthClientId: string;
}

function cleanValue(raw: unknown): string {
  return String(raw ?? '').trim();
}

function isValidAuthDomain(domain: string): boolean {
  if (!domain || /\s/.test(domain) || domain.includes('://') || domain.includes('/')) {
    return false;
  }
  return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain);
}

export function resolveFrontendFirebaseConfig(
  env: FirebaseFrontendEnv,
  productionFallback: RawFirebaseAppletConfig | null
): ResolvedFrontendFirebaseConfig {
  const runtimeEnv = cleanValue(
    env.APP_RUNTIME_ENV || env.VITE_APP_RUNTIME_ENV
  ).toLowerCase();
  const isStaging = runtimeEnv === 'staging';

  if (isStaging) {
    const missing: string[] = [];
    for (const key of REQUIRED_STAGING_FIREBASE_ENV_VARS) {
      if (!cleanValue(env[key])) {
        missing.push(key);
      }
    }
    if (missing.length > 0) {
      throw new Error(
        `[Firebase Staging Isolation] Build staging dihentikan: variabel wajib berikut belum diisi: ${missing.join(', ')}. Fallback ke firebase-applet-config.json produksi dilarang.`
      );
    }

    const projectId = cleanValue(env.VITE_FIREBASE_PROJECT_ID);
    const authDomain = cleanValue(env.VITE_FIREBASE_AUTH_DOMAIN);
    const apiKey = cleanValue(env.VITE_FIREBASE_API_KEY);
    const storageBucket = cleanValue(env.VITE_FIREBASE_STORAGE_BUCKET);
    const messagingSenderId = cleanValue(env.VITE_FIREBASE_MESSAGING_SENDER_ID);
    const appId = cleanValue(env.VITE_FIREBASE_APP_ID);
    const firestoreDatabaseId = cleanValue(env.VITE_FIREBASE_FIRESTORE_DATABASE_ID);
    const googleOAuthClientId = cleanValue(env.VITE_GOOGLE_OAUTH_CLIENT_ID);

    if (!/^[a-z0-9-]{4,63}$/.test(projectId)) {
      throw new Error(
        '[Firebase Staging Isolation] VITE_FIREBASE_PROJECT_ID tidak valid.'
      );
    }
    if (!isValidAuthDomain(authDomain)) {
      throw new Error(
        '[Firebase Staging Isolation] VITE_FIREBASE_AUTH_DOMAIN tidak valid (harus berupa domain tanpa skema/path, misalnya <project>.firebaseapp.com).'
      );
    }

    if (productionFallback) {
      const checks: ReadonlyArray<readonly [string, string, string | undefined, boolean]> = [
        ['VITE_FIREBASE_PROJECT_ID', projectId, productionFallback.projectId, true],
        ['VITE_FIREBASE_AUTH_DOMAIN', authDomain, productionFallback.authDomain, true],
        ['VITE_FIREBASE_API_KEY', apiKey, productionFallback.apiKey, false],
        ['VITE_FIREBASE_STORAGE_BUCKET', storageBucket, productionFallback.storageBucket, true],
        ['VITE_FIREBASE_MESSAGING_SENDER_ID', messagingSenderId, productionFallback.messagingSenderId, false],
        ['VITE_FIREBASE_APP_ID', appId, productionFallback.appId, false],
        ['VITE_FIREBASE_FIRESTORE_DATABASE_ID', firestoreDatabaseId, productionFallback.firestoreDatabaseId, false],
        ['VITE_GOOGLE_OAUTH_CLIENT_ID', googleOAuthClientId, productionFallback.oAuthClientId, false],
      ];

      const collisions: string[] = [];
      for (const [varName, stagingVal, prodVal, caseInsensitive] of checks) {
        const normalizedProd = cleanValue(prodVal);
        if (!normalizedProd) continue;
        const matches = caseInsensitive
          ? stagingVal.toLowerCase() === normalizedProd.toLowerCase()
          : stagingVal === normalizedProd;
        if (matches) {
          collisions.push(varName);
        }
      }

      if (collisions.length > 0) {
        throw new Error(
          `[Firebase Staging Isolation] Nilai staging bertabrakan dengan konfigurasi produksi pada: ${collisions.join(', ')}. Gunakan proyek Firebase staging terpisah.`
        );
      }
    }

    return {
      isStaging: true,
      runtimeEnv,
      firebaseConfig: {
        apiKey,
        authDomain,
        projectId,
        storageBucket,
        messagingSenderId,
        appId,
        firestoreDatabaseId,
      },
      googleOAuthClientId,
    };
  }

  if (!productionFallback) {
    throw new Error(
      '[Firebase Config] Konfigurasi Firebase produksi tidak tersedia pada build non-staging.'
    );
  }

  const overrideAuthDomain = cleanValue(env.VITE_FIREBASE_AUTH_DOMAIN);
  const resolvedAuthDomain =
    overrideAuthDomain && isValidAuthDomain(overrideAuthDomain)
      ? overrideAuthDomain
      : productionFallback.authDomain || 'getshortlinku.vercel.app';

  return {
    isStaging: false,
    runtimeEnv: runtimeEnv || 'default',
    firebaseConfig: {
      ...productionFallback,
      apiKey: cleanValue(env.VITE_FIREBASE_API_KEY) || productionFallback.apiKey,
      authDomain: resolvedAuthDomain,
      projectId: cleanValue(env.VITE_FIREBASE_PROJECT_ID) || productionFallback.projectId,
      storageBucket:
        cleanValue(env.VITE_FIREBASE_STORAGE_BUCKET) || productionFallback.storageBucket,
      messagingSenderId:
        cleanValue(env.VITE_FIREBASE_MESSAGING_SENDER_ID) ||
        productionFallback.messagingSenderId,
      appId: cleanValue(env.VITE_FIREBASE_APP_ID) || productionFallback.appId,
      firestoreDatabaseId:
        cleanValue(env.VITE_FIREBASE_FIRESTORE_DATABASE_ID) ||
        productionFallback.firestoreDatabaseId,
    },
    googleOAuthClientId:
      cleanValue(env.VITE_GOOGLE_OAUTH_CLIENT_ID) ||
      cleanValue(productionFallback.oAuthClientId),
  };
}
