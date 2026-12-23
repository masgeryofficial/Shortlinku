import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const resolvedFirebaseConfig = {
  ...firebaseConfig,
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || firebaseConfig.apiKey,
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN &&
    !import.meta.env.VITE_FIREBASE_AUTH_DOMAIN.includes('firebaseapp.com')
      ? import.meta.env.VITE_FIREBASE_AUTH_DOMAIN
      : (typeof window !== 'undefined' &&
          window.location.hostname === 'getshortlinku.vercel.app'
          ? window.location.hostname
          : (firebaseConfig.authDomain || 'getshortlinku.vercel.app')),
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || firebaseConfig.projectId,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || firebaseConfig.storageBucket,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || firebaseConfig.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || firebaseConfig.appId,
  firestoreDatabaseId:
    import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || firebaseConfig.firestoreDatabaseId,
};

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
export const googleOAuthClientId =
  (firebaseConfig as any).oAuthClientId || '400684154403-aono6li40pjv1qek6osq69h11idphmrq.apps.googleusercontent.com';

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
