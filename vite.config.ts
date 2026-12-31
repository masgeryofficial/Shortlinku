import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'path';
import {defineConfig, loadEnv, type Plugin} from 'vite';
import {
  resolveFrontendFirebaseConfig,
  type RawFirebaseAppletConfig,
} from './src/lib/firebaseConfigResolver.ts';

const VIRTUAL_PROD_FALLBACK_ID = 'virtual:firebase-production-fallback';
const RESOLVED_VIRTUAL_PROD_FALLBACK_ID = `\0${VIRTUAL_PROD_FALLBACK_ID}`;

function firebaseProductionFallbackPlugin(
  isStaging: boolean,
  productionFallback: RawFirebaseAppletConfig | null
): Plugin {
  return {
    name: 'shortlinku-firebase-production-fallback',
    resolveId(id) {
      if (id === VIRTUAL_PROD_FALLBACK_ID) {
        return RESOLVED_VIRTUAL_PROD_FALLBACK_ID;
      }
      return null;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_PROD_FALLBACK_ID) {
        return null;
      }
      if (isStaging) {
        // Guarantees zero production Firebase metadata is bundled into staging output.
        return 'export default null;';
      }
      return `export default ${JSON.stringify(productionFallback)};`;
    },
  };
}

export default defineConfig(({mode}) => {
  const fileEnv = loadEnv(mode, process.cwd(), '');
  const pick = (key: string) => process.env[key] ?? fileEnv[key] ?? '';
  const runtimeEnv = (
    pick('APP_RUNTIME_ENV') || pick('VITE_APP_RUNTIME_ENV')
  ).trim().toLowerCase();
  const isStaging = runtimeEnv === 'staging';

  const prodConfigPath = path.resolve(import.meta.dirname, 'firebase-applet-config.json');
  const productionFallback = JSON.parse(
    fs.readFileSync(prodConfigPath, 'utf8')
  ) as RawFirebaseAppletConfig;

  if (isStaging) {
    resolveFrontendFirebaseConfig(
      {
        APP_RUNTIME_ENV: runtimeEnv,
        VITE_APP_RUNTIME_ENV: runtimeEnv,
        VITE_FIREBASE_PROJECT_ID: pick('VITE_FIREBASE_PROJECT_ID'),
        VITE_FIREBASE_AUTH_DOMAIN: pick('VITE_FIREBASE_AUTH_DOMAIN'),
        VITE_FIREBASE_API_KEY: pick('VITE_FIREBASE_API_KEY'),
        VITE_FIREBASE_STORAGE_BUCKET: pick('VITE_FIREBASE_STORAGE_BUCKET'),
        VITE_FIREBASE_MESSAGING_SENDER_ID: pick('VITE_FIREBASE_MESSAGING_SENDER_ID'),
        VITE_FIREBASE_APP_ID: pick('VITE_FIREBASE_APP_ID'),
        VITE_FIREBASE_FIRESTORE_DATABASE_ID: pick('VITE_FIREBASE_FIRESTORE_DATABASE_ID'),
        VITE_GOOGLE_OAUTH_CLIENT_ID: pick('VITE_GOOGLE_OAUTH_CLIENT_ID'),
      },
      productionFallback
    );
  }

  return {
    plugins: [
      firebaseProductionFallbackPlugin(isStaging, isStaging ? null : productionFallback),
      react(),
      tailwindcss(),
    ],
    define: {
      'import.meta.env.VITE_APP_RUNTIME_ENV': JSON.stringify(runtimeEnv),
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
