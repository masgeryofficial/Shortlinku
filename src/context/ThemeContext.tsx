import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  GlobalWebsiteThemeState,
  ThemeDesignTokens,
  WebsiteTheme,
} from '../types';
import {
  BUILT_IN_WEBSITE_THEMES,
  buildThemeCssVariables,
  DEFAULT_THEME_ID,
  mergeThemeTokens,
  normalizeWebsiteThemesCatalog,
} from '../lib/themePresets';
import {
  applyGlobalWebsiteThemeApi,
  createWebsiteThemeApi,
  deleteWebsiteThemeApi,
  fetchGlobalWebsiteThemeState,
  saveCustomThemeOverridesApi,
  setDefaultWebsiteThemeApi,
  updateWebsiteThemeApi,
  uploadWebsiteThemeThumbnailApi,
} from '../lib/dbService';
import { useRealtimeSocket } from '../lib/useRealtimeSocket';

export type ThemeMode = 'light' | 'dark';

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
}

const THEME_MODE_STORAGE_KEY = 'shortlinku_theme';

function readSavedThemeMode(): ThemeMode | null {
  try {
    if (typeof window === 'undefined') return null;
    const saved = window.localStorage.getItem(THEME_MODE_STORAGE_KEY);
    return saved === 'dark' || saved === 'light' ? saved : null;
  } catch {
    return null;
  }
}

function writeSavedThemeMode(mode: ThemeMode | null) {
  try {
    if (typeof window === 'undefined') return;
    if (mode === 'dark' || mode === 'light') {
      window.localStorage.setItem(THEME_MODE_STORAGE_KEY, mode);
    } else {
      window.localStorage.removeItem(THEME_MODE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted browsers
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeState, setThemeState] = useState<GlobalWebsiteThemeState>(() => buildInitialState());
  const [localColorModeOverride, setLocalColorModeOverride] = useState<ThemeMode | null>(() => readSavedThemeMode());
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

  useEffect(() => {
    applyResolvedTokensToRoot(activeTheme.id, resolvedTokens);
  }, [activeTheme.id, resolvedTokens]);

  const commitServerState = useCallback((nextState: GlobalWebsiteThemeState, clearLocalMode = false) => {
    const sig = `${nextState.activeThemeId}:${nextState.updatedAt}:${JSON.stringify(nextState.customOverrides || {})}`;
    const hadPreviousSignature = lastGlobalSignatureRef.current !== '';
    const changed = hadPreviousSignature && sig !== lastGlobalSignatureRef.current;
    lastGlobalSignatureRef.current = sig;
    if (clearLocalMode || changed) {
      setLocalColorModeOverride(null);
      writeSavedThemeMode(null);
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

  useEffect(() => {
    void refreshGlobalTheme();
  }, [refreshGlobalTheme]);

  useRealtimeSocket('public', (evt) => {
    if (evt?.type === 'theme:updated' && evt.data) {
      void refreshGlobalTheme();
    }
  });

  const setTheme = useCallback((mode: ThemeMode) => {
    setLocalColorModeOverride(mode);
    writeSavedThemeMode(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setLocalColorModeOverride((prev) => {
      const current = prev || resolvedTokens.colorMode;
      const next: ThemeMode = current === 'dark' ? 'light' : 'dark';
      writeSavedThemeMode(next);
      return next;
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
