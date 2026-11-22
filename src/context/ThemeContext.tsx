import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  GlobalWebsiteThemeState,
  ThemeDesignTokens,
  WebsiteTheme,
} from '../types';
import {
  BUILT_IN_WEBSITE_THEMES,
  buildThemeCssVariables,
  DEFAULT_THEME_ID,
  getBuiltInWebsiteTheme,
  mergeThemeTokens,
  normalizeWebsiteThemesCatalog,
} from '../lib/themePresets';
import {
  applyGlobalWebsiteThemeApi,
  createWebsiteThemeApi,
  deleteWebsiteThemeApi,
  fetchGlobalWebsiteThemeState,
  isFirestoreQuotaDegraded,
  saveCustomThemeOverridesApi,
  setDefaultWebsiteThemeApi,
  updateWebsiteThemeApi,
  uploadWebsiteThemeThumbnailApi,
} from '../lib/dbService';
import { db } from '../lib/firebase';
import { useRealtimeSocket } from '../lib/useRealtimeSocket';

export type ThemeMode = 'light' | 'dark';

const ACTIVE_THEME_SNAPSHOT_KEY = 'shortlinku_active_theme_v1';

interface ThemeContextValue {
  theme: ThemeMode;
  isDark: boolean;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  themes: WebsiteTheme[];
  activeTheme: WebsiteTheme;
  activeThemeId: string;
  defaultThemeId: string;
  customOverrides: Partial<ThemeDesignTokens>;
  resolvedTokens: ThemeDesignTokens;
  themeLoading: boolean;
  refreshGlobalTheme: (opts?: { adminView?: boolean }) => Promise<void>;
  applyGlobalTheme: (
    themeId: string,
    opts?: { preserveOverrides?: boolean }
  ) => Promise<GlobalWebsiteThemeState>;
  saveCustomOverrides: (
    overrides: Partial<ThemeDesignTokens>
  ) => Promise<GlobalWebsiteThemeState>;
  resetCustomOverrides: () => Promise<GlobalWebsiteThemeState>;
  restoreDefaultTheme: () => Promise<GlobalWebsiteThemeState>;
  createWebsiteTheme: (payload: {
    name: string;
    description?: string;
    category?: WebsiteTheme['category'];
    thumbnailUrl?: string;
    thumbnailDataUrl?: string;
    tokens?: Partial<ThemeDesignTokens>;
    duplicateFromId?: string;
    enabled?: boolean;
  }) => Promise<{ theme: WebsiteTheme; state: GlobalWebsiteThemeState }>;
  updateWebsiteTheme: (
    themeId: string,
    patch: Partial<{
      name: string;
      description: string;
      category: WebsiteTheme['category'];
      thumbnailUrl: string;
      thumbnailDataUrl: string;
      enabled: boolean;
      tokens: ThemeDesignTokens;
    }>
  ) => Promise<{ theme: WebsiteTheme; state: GlobalWebsiteThemeState }>;
  duplicateWebsiteTheme: (
    sourceId: string,
    name?: string
  ) => Promise<{ theme: WebsiteTheme; state: GlobalWebsiteThemeState }>;
  setDefaultWebsiteTheme: (themeId: string) => Promise<GlobalWebsiteThemeState>;
  deleteWebsiteTheme: (themeId: string) => Promise<GlobalWebsiteThemeState>;
  uploadWebsiteThemeThumbnail: (
    imageData: string
  ) => Promise<{ thumbnailUrl: string; thumbnailDataUrl?: string }>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function buildInitialState(): GlobalWebsiteThemeState {
  const defaultCatalog = normalizeWebsiteThemesCatalog(BUILT_IN_WEBSITE_THEMES);
  return {
    activeThemeId: DEFAULT_THEME_ID,
    defaultThemeId: DEFAULT_THEME_ID,
    customOverrides: {},
    themes: defaultCatalog,
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function readCachedBootstrapTheme(): {
  activeThemeId?: string;
  tokens?: Partial<ThemeDesignTokens>;
} | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_THEME_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function applyResolvedTokensToRoot(
  themeId: string,
  tokens: ThemeDesignTokens
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const vars = buildThemeCssVariables(tokens);
  for (const [prop, val] of Object.entries(vars)) {
    root.style.setProperty(prop, val);
  }
  root.setAttribute('data-website-theme', themeId);
  root.setAttribute('data-layout-style', tokens.layoutStyle);
  root.setAttribute('data-sidebar-style', tokens.sidebarStyle);
  root.setAttribute('data-navbar-style', tokens.navbarStyle);
  root.setAttribute('data-radius-scale', tokens.radiusScale);
  root.setAttribute('data-shadow-scale', tokens.shadowScale);

  if (tokens.colorMode === 'dark') {
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
  }

  try {
    window.localStorage.setItem(
      ACTIVE_THEME_SNAPSHOT_KEY,
      JSON.stringify({
        activeThemeId: themeId,
        tokens,
        colorMode: tokens.colorMode,
        updatedAt: Date.now(),
      })
    );
  } catch {
    // non-fatal fast-hydration cache write
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeState, setThemeState] = useState<GlobalWebsiteThemeState>(() => {
    const base = buildInitialState();
    const cached = readCachedBootstrapTheme();
    if (cached?.activeThemeId) {
      const matched = getBuiltInWebsiteTheme(cached.activeThemeId);
      return {
        ...base,
        activeThemeId: matched.id,
      };
    }
    return base;
  });
  const [localColorModeOverride, setLocalColorModeOverride] = useState<ThemeMode | null>(null);
  const [themeLoading, setThemeLoading] = useState<boolean>(true);
  const lastGlobalSignatureRef = useRef<string>('');

  const activeTheme = useMemo(() => {
    return (
      themeState.themes.find((t) => t.id === themeState.activeThemeId) ||
      themeState.themes.find((t) => t.id === themeState.defaultThemeId) ||
      themeState.themes[0] ||
      BUILT_IN_WEBSITE_THEMES[0]
    );
  }, [themeState]);

  const resolvedTokens = useMemo<ThemeDesignTokens>(() => {
    const mergedGlobal = mergeThemeTokens(activeTheme.tokens, themeState.customOverrides);
    if (!localColorModeOverride || localColorModeOverride === mergedGlobal.colorMode) {
      return mergedGlobal;
    }
    return mergeThemeTokens(mergedGlobal, { colorMode: localColorModeOverride });
  }, [activeTheme, themeState.customOverrides, localColorModeOverride]);

  // Apply CSS custom properties whenever resolvedTokens or activeTheme changes
  useEffect(() => {
    applyResolvedTokensToRoot(activeTheme.id, resolvedTokens);
  }, [activeTheme.id, resolvedTokens]);

  const commitServerState = useCallback((nextState: GlobalWebsiteThemeState, clearLocalMode = false) => {
    const sig = `${nextState.activeThemeId}:${nextState.updatedAt}:${JSON.stringify(nextState.customOverrides || {})}`;
    const changed = sig !== lastGlobalSignatureRef.current;
    lastGlobalSignatureRef.current = sig;
    if (clearLocalMode || changed) {
      setLocalColorModeOverride(null);
    }
    setThemeState(nextState);
  }, []);

  const refreshGlobalTheme = useCallback(
    async (opts?: { adminView?: boolean }) => {
      try {
        const next = await fetchGlobalWebsiteThemeState(opts);
        commitServerState(next, false);
      } finally {
        setThemeLoading(false);
      }
    },
    [commitServerState]
  );

  // Initial fetch + periodic refresh on mount
  useEffect(() => {
    void refreshGlobalTheme();
  }, [refreshGlobalTheme]);

  // Real-time WebSocket updates across all connected browsers when admin applies/customizes a theme
  useRealtimeSocket('public', (evt) => {
    if (evt?.type === 'theme:updated' && evt.data) {
      void refreshGlobalTheme();
    }
  });

  // Firestore real-time config listener for instant cross-device synchronization
  useEffect(() => {
    if (isFirestoreQuotaDegraded()) return;
    let unsub: (() => void) | undefined;
    try {
      unsub = onSnapshot(
        doc(db, 'website_theme_config', 'global'),
        (snap) => {
          if (snap.exists()) {
            void refreshGlobalTheme();
          }
        },
        () => {
          // ignore snapshot permission/quota errors gracefully
        }
      );
    } catch {
      // ignore listener errors
    }
    return () => {
      if (unsub) unsub();
    };
  }, [refreshGlobalTheme]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setLocalColorModeOverride(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setLocalColorModeOverride((prev) => {
      const current = prev || resolvedTokens.colorMode;
      return current === 'dark' ? 'light' : 'dark';
    });
  }, [resolvedTokens.colorMode]);

  const applyGlobalTheme = useCallback(
    async (themeId: string, opts?: { preserveOverrides?: boolean }) => {
      const nextState = await applyGlobalWebsiteThemeApi(themeId, opts);
      commitServerState(nextState, true);
      return nextState;
    },
    [commitServerState]
  );

  const saveCustomOverrides = useCallback(
    async (overrides: Partial<ThemeDesignTokens>) => {
      const nextState = await saveCustomThemeOverridesApi('save', overrides);
      commitServerState(nextState, true);
      return nextState;
    },
    [commitServerState]
  );

  const resetCustomOverrides = useCallback(async () => {
    const nextState = await saveCustomThemeOverridesApi('reset_overrides');
    commitServerState(nextState, true);
    return nextState;
  }, [commitServerState]);

  const restoreDefaultTheme = useCallback(async () => {
    const nextState = await saveCustomThemeOverridesApi('restore_default');
    commitServerState(nextState, true);
    return nextState;
  }, [commitServerState]);

  const createWebsiteTheme = useCallback(
    async (payload: {
      name: string;
      description?: string;
      category?: WebsiteTheme['category'];
      thumbnailUrl?: string;
      thumbnailDataUrl?: string;
      tokens?: Partial<ThemeDesignTokens>;
      duplicateFromId?: string;
      enabled?: boolean;
    }) => {
      const result = await createWebsiteThemeApi(payload);
      commitServerState(result.state, false);
      return result;
    },
    [commitServerState]
  );

  const updateWebsiteTheme = useCallback(
    async (
      themeId: string,
      patch: Partial<{
        name: string;
        description: string;
        category: WebsiteTheme['category'];
        thumbnailUrl: string;
        thumbnailDataUrl: string;
        enabled: boolean;
        tokens: ThemeDesignTokens;
      }>
    ) => {
      const result = await updateWebsiteThemeApi(themeId, patch);
      commitServerState(result.state, false);
      return result;
    },
    [commitServerState]
  );

  const duplicateWebsiteTheme = useCallback(
    async (sourceId: string, name?: string) => {
      const source = themeState.themes.find((t) => t.id === sourceId);
      const nextName = (name || (source ? `${source.name} (Salinan)` : 'Tema Salinan')).trim();
      const result = await createWebsiteThemeApi({
        name: nextName,
        duplicateFromId: sourceId,
        category: source?.category || 'Custom',
        description: source?.description,
        thumbnailUrl: source?.thumbnailUrl,
        tokens: source?.tokens,
      });
      commitServerState(result.state, false);
      return result;
    },
    [themeState.themes, commitServerState]
  );

  const setDefaultWebsiteTheme = useCallback(
    async (themeId: string) => {
      const nextState = await setDefaultWebsiteThemeApi(themeId);
      commitServerState(nextState, false);
      return nextState;
    },
    [commitServerState]
  );

  const deleteWebsiteTheme = useCallback(
    async (themeId: string) => {
      const nextState = await deleteWebsiteThemeApi(themeId);
      commitServerState(nextState, false);
      return nextState;
    },
    [commitServerState]
  );

  const uploadWebsiteThemeThumbnail = useCallback(async (imageData: string) => {
    return uploadWebsiteThemeThumbnailApi(imageData);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme: resolvedTokens.colorMode,
      isDark: resolvedTokens.colorMode === 'dark',
      setTheme,
      toggleTheme,
      themes: themeState.themes,
      activeTheme,
      activeThemeId: themeState.activeThemeId,
      defaultThemeId: themeState.defaultThemeId,
      customOverrides: themeState.customOverrides || {},
      resolvedTokens,
      themeLoading,
      refreshGlobalTheme,
      applyGlobalTheme,
      saveCustomOverrides,
      resetCustomOverrides,
      restoreDefaultTheme,
      createWebsiteTheme,
      updateWebsiteTheme,
      duplicateWebsiteTheme,
      setDefaultWebsiteTheme,
      deleteWebsiteTheme,
      uploadWebsiteThemeThumbnail,
    }),
    [
      resolvedTokens,
      setTheme,
      toggleTheme,
      themeState,
      activeTheme,
      themeLoading,
      refreshGlobalTheme,
      applyGlobalTheme,
      saveCustomOverrides,
      resetCustomOverrides,
      restoreDefaultTheme,
      createWebsiteTheme,
      updateWebsiteTheme,
      duplicateWebsiteTheme,
      setDefaultWebsiteTheme,
      deleteWebsiteTheme,
      uploadWebsiteThemeThumbnail,
    ]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
