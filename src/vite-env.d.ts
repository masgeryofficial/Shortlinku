/// <reference types="vite/client" />

declare module 'virtual:firebase-production-fallback' {
  import type { RawFirebaseAppletConfig } from './lib/firebaseConfigResolver';
  const fallbackConfig: RawFirebaseAppletConfig | null;
  export default fallbackConfig;
}
