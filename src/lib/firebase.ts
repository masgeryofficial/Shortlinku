import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import firebaseConfig from 'virtual:firebase-production-fallback';
import { resolveFrontendFirebaseConfig } from './firebaseConfigResolver';

const {
  firebaseConfig: resolvedFirebaseConfig,
  googleOAuthClientId: resolvedGoogleOAuthClientId,
} = resolveFrontendFirebaseConfig(
  {
    APP_RUNTIME_ENV: import.meta.env.VITE_APP_RUNTIME_ENV,
    VITE_APP_RUNTIME_ENV: import.meta.env.VITE_APP_RUNTIME_ENV,
    VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
    VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    VITE_FIREBASE_STORAGE_BUCKET: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    VITE_FIREBASE_MESSAGING_SENDER_ID: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
    VITE_FIREBASE_FIRESTORE_DATABASE_ID: import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
    VITE_GOOGLE_OAUTH_CLIENT_ID: import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID,
  },
  firebaseConfig
);

const app = initializeApp(resolvedFirebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, resolvedFirebaseConfig.firestoreDatabaseId);
export const storage = getStorage(app);
export const firebaseProjectMeta = {
  projectId: resolvedFirebaseConfig.projectId,
  firestoreDatabaseId: resolvedFirebaseConfig.firestoreDatabaseId,
  authDomain: resolvedFirebaseConfig.authDomain,
  storageBucket: resolvedFirebaseConfig.storageBucket,
};
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });
export { signInWithCredential };
export const googleOAuthClientId = resolvedGoogleOAuthClientId;

export async function testFirestoreConnectionReadOnly(): Promise<{
  ok: boolean;
  exists: boolean;
  error?: string;
}> {
  try {
    const snap = await getDocFromServer(doc(db, 'admin_settings', 'public'));
    return { ok: true, exists: snap.exists() };
  } catch (error: any) {
    const msg = error instanceof Error ? error.message : String(error || 'Firestore connection failed');
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return { ok: false, exists: false, error: msg };
  }
}

export async function uploadPublicEmailAssetToFirebaseStorage(
  assetType: 'logo' | 'banner',
  blobOrFile: Blob,
  mimeTypeHint?: string,
  customFilename?: string
): Promise<{ url: string; objectPath: string }> {
  if (!auth.currentUser) {
    throw new Error('Login Firebase Super Admin diperlukan untuk mengunggah aset ke Firebase Storage.');
  }
  const contentType = mimeTypeHint || blobOrFile.type || 'image/png';
  const ext = contentType.includes('jpeg') || contentType.includes('jpg')
    ? 'jpg'
    : contentType.includes('webp')
    ? 'webp'
    : 'png';
  const safeBaseName = customFilename
    ? customFilename.replace(/[^a-zA-Z0-9_.-]/g, '_')
    : `${assetType}_${Date.now().toString(36)}.${ext}`;
  const objectPath = `public-email-assets/${safeBaseName}`;
  const storageRef = ref(storage, objectPath);
  await uploadBytes(storageRef, blobOrFile, {
    contentType,
    cacheControl: 'public, max-age=604800',
  });
  const url = await getDownloadURL(storageRef);
  return { url, objectPath };
}
