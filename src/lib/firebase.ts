import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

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
