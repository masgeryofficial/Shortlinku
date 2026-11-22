import {
  ThemeDesignTokens,
  ThemePresetId,
  ThemeRadiusScale,
  ThemeShadowScale,
  WebsiteTheme,
} from '../types';
import thumbShortlinkuDefault from '../assets/images/theme_shortlinku_default_1795360686345.jpg';
import thumbMidnightPro from '../assets/images/theme_midnight_pro_1795360688810.jpg';
import thumbEmeraldBusiness from '../assets/images/theme_emerald_business_1795360688517.jpg';
import thumbPurpleGalaxy from '../assets/images/theme_purple_galaxy_1795360687880.jpg';
import thumbSunsetCreative from '../assets/images/theme_sunset_creative_1795360687584.jpg';
import thumbBlackGoldPremium from '../assets/images/theme_black_gold_premium_1795360687433.jpg';

export const DEFAULT_THEME_ID = 'shortlinku-default';

export const BUILT_IN_THEME_IMAGES: Record<string, string> = {
  'shortlinku-default': thumbShortlinkuDefault,
  'midnight-pro': thumbMidnightPro,
  'emerald-business': thumbEmeraldBusiness,
  'purple-galaxy': thumbPurpleGalaxy,
  'sunset-creative': thumbSunsetCreative,
  'black-gold-premium': thumbBlackGoldPremium,
};

export const AVAILABLE_THEME_FONTS = [
  { id: 'Plus Jakarta Sans', label: 'Plus Jakarta Sans (SaaS Modern)' },
  { id: 'Outfit', label: 'Outfit (Geometric Futuristic)' },
  { id: 'Manrope', label: 'Manrope (Corporate Precision)' },
  { id: 'DM Sans', label: 'DM Sans (Clean Editorial)' },
  { id: 'Public Sans', label: 'Public Sans (High Legibility)' },
  { id: 'Playfair Display', label: 'Playfair Display (Luxury Serif)' },
];

export const BUILT_IN_WEBSITE_THEMES: WebsiteTheme[] = [
  {
    id: 'shortlinku-default',
    name: 'Shortlinku Default',
    description:
      'Tema bawaan resmi Shortlinku dengan palet putih bersih, biru kobalt, dan aksen indigo. Minimalis, modern, dan optimal untuk keterbacaan tabel CPM serta formulir shortlink.',
    category: 'Minimalist',
    thumbnailUrl: thumbShortlinkuDefault,
    enabled: true,
    isBuiltIn: true,
    isDefault: true,
    tokens: {
      primaryColor: '#2563EB',
      secondaryColor: '#4F46E5',
      accentColor: '#0EA5E9',
      backgroundColor: '#F8FAFC',
      surfaceColor: '#FFFFFF',
      surfaceMutedColor: '#F1F5F9',
      textColor: '#0F172A',
      textMutedColor: '#475569',
      borderColor: '#E2E8F0',
      sidebarBg: '#0F172A',
      sidebarText: '#E2E8F0',
      navbarBg: 'rgba(255, 255, 255, 0.94)',
      navbarText: '#0F172A',
      heroBg: '#FFFFFF',
      footerBg: '#0F172A',
      footerText: '#CBD5E1',
      fontFamily: 'Plus Jakarta Sans',
      displayFontFamily: 'Plus Jakarta Sans',
      radiusScale: 'rounded',
      shadowScale: 'subtle',
      sidebarStyle: 'dark-accent',
      navbarStyle: 'glass',
      layoutStyle: 'minimal',
      colorMode: 'light',
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'midnight-pro',
    name: 'Midnight Pro',
    description:
      'Desain dark mode profesional memadukan dark navy pekat, obsidian hitam, dan aksen ungu elektrik. Dirancang untuk kenyamanan mata dan tampilan developer analytics berkelas.',
    category: 'Dark Mode',
    thumbnailUrl: thumbMidnightPro,
    enabled: true,
    isBuiltIn: true,
    isDefault: false,
    tokens: {
      primaryColor: '#7C3AED',
      secondaryColor: '#4F46E5',
      accentColor: '#38BDF8',
      backgroundColor: '#060A14',
      surfaceColor: '#0F172A',
      surfaceMutedColor: '#162038',
      textColor: '#F8FAFC',
      textMutedColor: '#94A3B8',
      borderColor: '#1E293B',
      sidebarBg: '#04070F',
      sidebarText: '#CBD5E1',
      navbarBg: 'rgba(11, 17, 32, 0.92)',
      navbarText: '#F8FAFC',
      heroBg: '#0B1120',
      footerBg: '#03050B',
      footerText: '#94A3B8',
      fontFamily: 'Manrope',
      displayFontFamily: 'Outfit',
      radiusScale: 'rounded',
      shadowScale: 'glow',
      sidebarStyle: 'dark-accent',
      navbarStyle: 'glass',
      layoutStyle: 'dark-pro',
      colorMode: 'dark',
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'emerald-business',
    name: 'Emerald Business',
    description:
      'Estetika bisnis & fintech modern dengan permukaan putih tajam, hijau emerald terstruktur, dan abu-abu slate. Menonjolkan metrik pendapatan, kepastian data, dan kredibilitas korporat.',
    category: 'Corporate',
    thumbnailUrl: thumbEmeraldBusiness,
    enabled: true,
    isBuiltIn: true,
    isDefault: false,
    tokens: {
      primaryColor: '#059669',
      secondaryColor: '#0F766E',
      accentColor: '#10B981',
      backgroundColor: '#F3F7F5',
      surfaceColor: '#FFFFFF',
      surfaceMutedColor: '#ECFDF5',
      textColor: '#0F172A',
      textMutedColor: '#475569',
      borderColor: '#D1FAE5',
      sidebarBg: '#FFFFFF',
      sidebarText: '#1E293B',
      navbarBg: '#FFFFFF',
      navbarText: '#0F172A',
      heroBg: '#F8FCFA',
      footerBg: '#064E3B',
      footerText: '#D1FAE5',
      fontFamily: 'Public Sans',
      displayFontFamily: 'Manrope',
      radiusScale: 'sharp',
      shadowScale: 'subtle',
      sidebarStyle: 'bordered',
      navbarStyle: 'solid',
      layoutStyle: 'corporate',
      colorMode: 'light',
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'purple-galaxy',
    name: 'Purple Galaxy',
    description:
      'Nuansa futuristik dan elegan bernuansa ungu kosmik, violet bercahaya, serta gradient atmosferik halus. Memberikan kesan platform teknologi generasi berikutnya yang memukau.',
    category: 'Futuristic',
    thumbnailUrl: thumbPurpleGalaxy,
    enabled: true,
    isBuiltIn: true,
    isDefault: false,
    tokens: {
      primaryColor: '#9333EA',
      secondaryColor: '#6366F1',
      accentColor: '#E879F9',
      backgroundColor: '#110724',
      surfaceColor: '#1B0E36',
      surfaceMutedColor: '#27154B',
      textColor: '#F5F3FF',
      textMutedColor: '#C4B5FD',
      borderColor: '#3B216E',
      sidebarBg: 'rgba(19, 8, 41, 0.94)',
      sidebarText: '#EDE9FE',
      navbarBg: 'linear-gradient(90deg, #1E0B3B 0%, #31105F 100%)',
      navbarText: '#F5F3FF',
      heroBg: '#170A2E',
      footerBg: '#0B0418',
      footerText: '#C4B5FD',
      fontFamily: 'DM Sans',
      displayFontFamily: 'Outfit',
      radiusScale: 'soft',
      shadowScale: 'glow',
      sidebarStyle: 'translucent',
      navbarStyle: 'gradient',
      layoutStyle: 'galaxy-glass',
      colorMode: 'dark',
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'sunset-creative',
    name: 'Sunset Creative',
    description:
      'Desain kreatif ekspresif memadukan kanvas putih hangat, oranye senja cerah, dan coral modern dengan sudut kartu lembut. Cocok untuk kreator konten dan agensi digital.',
    category: 'Creative',
    thumbnailUrl: thumbSunsetCreative,
    enabled: true,
    isBuiltIn: true,
    isDefault: false,
    tokens: {
      primaryColor: '#EA580C',
      secondaryColor: '#F43F5E',
      accentColor: '#FB923C',
      backgroundColor: '#FFFBF7',
      surfaceColor: '#FFFFFF',
      surfaceMutedColor: '#FFF1E8',
      textColor: '#1C1917',
      textMutedColor: '#57534E',
      borderColor: '#FED7AA',
      sidebarBg: '#27130B',
      sidebarText: '#FFEDD5',
      navbarBg: 'linear-gradient(90deg, rgba(255,251,247,0.96) 0%, rgba(255,241,232,0.96) 100%)',
      navbarText: '#1C1917',
      heroBg: '#FFF7F0',
      footerBg: '#1C120E',
      footerText: '#FED7AA',
      fontFamily: 'Plus Jakarta Sans',
      displayFontFamily: 'DM Sans',
      radiusScale: 'soft',
      shadowScale: 'elevated',
      sidebarStyle: 'solid',
      navbarStyle: 'gradient',
      layoutStyle: 'creative-bold',
      colorMode: 'light',
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'black-gold-premium',
    name: 'Black Gold Premium',
    description:
      'Tema mewah dan eksklusif berbalut hitam obsidian, charcoal elegan, dan aksen emas metalik dengan tipografi serif editorial. Memberikan kesan VIP & enterprise kelas atas.',
    category: 'Luxury',
    thumbnailUrl: thumbBlackGoldPremium,
    enabled: true,
    isBuiltIn: true,
    isDefault: false,
    tokens: {
      primaryColor: '#D4AF37',
      secondaryColor: '#B45309',
      accentColor: '#FDE68A',
      backgroundColor: '#09090B',
      surfaceColor: '#141417',
      surfaceMutedColor: '#1D1D22',
      textColor: '#FAF5E4',
      textMutedColor: '#B8AD8F',
      borderColor: '#332C1B',
      sidebarBg: '#0B0B0D',
      sidebarText: '#EFE6CC',
      navbarBg: 'rgba(12, 12, 14, 0.96)',
      navbarText: '#FAF5E4',
      heroBg: '#101013',
      footerBg: '#050506',
      footerText: '#D6C9A5',
      fontFamily: 'DM Sans',
      displayFontFamily: 'Playfair Display',
      radiusScale: 'sharp',
      shadowScale: 'elevated',
      sidebarStyle: 'bordered',
      navbarStyle: 'minimal',
      layoutStyle: 'luxury-exec',
      colorMode: 'dark',
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export function resolveWebsiteThemeId(rawId?: string | ThemePresetId | null): string {
  const val = String(rawId || '').trim();
  switch (val) {
    case 'classic_cobalt':
    case 'shortlinku-default':
      return 'shortlinku-default';
    case 'midnight_obsidian':
    case 'midnight-pro':
      return 'midnight-pro';
    case 'emerald_fintech':
    case 'emerald-business':
      return 'emerald-business';
    case 'editorial_warm':
    case 'sunset-creative':
      return 'sunset-creative';
    case 'purple-galaxy':
      return 'purple-galaxy';
    case 'black-gold-premium':
      return 'black-gold-premium';
    default:
      return val || DEFAULT_THEME_ID;
  }
}

export function getBuiltInWebsiteTheme(id?: string | null): WebsiteTheme {
  const resolved = resolveWebsiteThemeId(id);
  return (
    BUILT_IN_WEBSITE_THEMES.find((t) => t.id === resolved) ||
    BUILT_IN_WEBSITE_THEMES[0]
  );
}

export function computeHexBrightness(hexColor: string): number {
  const clean = String(hexColor || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{3,6}$/.test(clean)) return 128;
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000;
}

export function getContrastTextForHex(hexColor: string): '#FFFFFF' | '#09090B' {
  return computeHexBrightness(hexColor) >= 158 ? '#09090B' : '#FFFFFF';
}

export function darkenHex(hexColor: string, amountPct = 14): string {
  const clean = String(hexColor || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return hexColor;
  const factor = Math.max(0, 1 - amountPct / 100);
  const r = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function getRadiusValues(scale: ThemeRadiusScale): {
  sm: string;
  md: string;
  lg: string;
  xl: string;
} {
  switch (scale) {
    case 'sharp':
      return { sm: '4px', md: '6px', lg: '8px', xl: '10px' };
    case 'soft':
      return { sm: '10px', md: '14px', lg: '18px', xl: '24px' };
    case 'pill':
      return { sm: '12px', md: '18px', lg: '24px', xl: '28px' };
    case 'rounded':
    default:
      return { sm: '6px', md: '10px', lg: '14px', xl: '18px' };
  }
}

export function getShadowValues(
  scale: ThemeShadowScale,
  primaryColor: string,
  isDark: boolean
): { card: string; elevated: string } {
  switch (scale) {
    case 'none':
      return { card: 'none', elevated: 'none' };
    case 'elevated':
      return {
        card: isDark
          ? '0 10px 28px -8px rgba(0, 0, 0, 0.65)'
          : '0 10px 28px -10px rgba(15, 23, 42, 0.12)',
        elevated: isDark
          ? '0 22px 48px -12px rgba(0, 0, 0, 0.78)'
          : '0 20px 42px -12px rgba(15, 23, 42, 0.16)',
      };
    case 'glow':
      return {
        card: `0 0 0 1px ${primaryColor}24, 0 12px 32px -10px ${primaryColor}28`,
        elevated: `0 0 0 1px ${primaryColor}38, 0 20px 46px -12px ${primaryColor}3b`,
      };
    case 'subtle':
    default:
      return {
        card: isDark
          ? '0 2px 10px rgba(0, 0, 0, 0.35)'
          : '0 1px 3px rgba(15, 23, 42, 0.05), 0 1px 2px rgba(15, 23, 42, 0.04)',
        elevated: isDark
          ? '0 12px 26px rgba(0, 0, 0, 0.45)'
          : '0 10px 24px -6px rgba(15, 23, 42, 0.09)',
      };
  }
}

export function mergeThemeTokens(
  base: ThemeDesignTokens,
  overrides?: Partial<ThemeDesignTokens> | null
): ThemeDesignTokens {
  if (!overrides) return { ...base };
  const merged: ThemeDesignTokens = {
    ...base,
    ...overrides,
  };
  // Ensure surface & mode stay harmonious if admin flipped colorMode only
  if (overrides.colorMode && overrides.colorMode !== base.colorMode) {
    if (overrides.colorMode === 'dark' && !overrides.backgroundColor) {
      merged.backgroundColor = '#090D16';
      merged.surfaceColor = '#0F172A';
      merged.surfaceMutedColor = '#1E293B';
      merged.textColor = '#F8FAFC';
      merged.textMutedColor = '#94A3B8';
      merged.borderColor = '#1E293B';
      merged.navbarBg = 'rgba(15, 23, 42, 0.94)';
      merged.navbarText = '#F8FAFC';
      merged.heroBg = '#0F172A';
    } else if (overrides.colorMode === 'light' && !overrides.backgroundColor) {
      merged.backgroundColor = '#F8FAFC';
      merged.surfaceColor = '#FFFFFF';
      merged.surfaceMutedColor = '#F1F5F9';
      merged.textColor = '#0F172A';
      merged.textMutedColor = '#475569';
      merged.borderColor = '#E2E8F0';
      merged.navbarBg = 'rgba(255, 255, 255, 0.94)';
      merged.navbarText = '#0F172A';
      merged.heroBg = '#FFFFFF';
    }
  }
  return merged;
}

export function buildThemeCssVariables(tokens: ThemeDesignTokens): Record<string, string> {
  const isDark = tokens.colorMode === 'dark';
  const radius = getRadiusValues(tokens.radiusScale);
  const shadows = getShadowValues(tokens.shadowScale, tokens.primaryColor, isDark);
  const primaryContrast = getContrastTextForHex(tokens.primaryColor);
  const secondaryContrast = getContrastTextForHex(tokens.secondaryColor);
  const primaryHover = darkenHex(tokens.primaryColor, 12);

  const sansStack = `"${tokens.fontFamily}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  const displayStack =
    tokens.displayFontFamily === 'Playfair Display'
      ? `"Playfair Display", Georgia, serif`
      : `"${tokens.displayFontFamily}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

  return {
    '--sl-primary': tokens.primaryColor,
    '--sl-primary-hover': primaryHover,
    '--sl-primary-contrast': primaryContrast,
    '--sl-secondary': tokens.secondaryColor,
    '--sl-secondary-contrast': secondaryContrast,
    '--sl-accent': tokens.accentColor,
    '--sl-bg': tokens.backgroundColor,
    '--sl-surface': tokens.surfaceColor,
    '--sl-surface-muted': tokens.surfaceMutedColor,
    '--sl-text': tokens.textColor,
    '--sl-text-muted': tokens.textMutedColor,
    '--sl-border': tokens.borderColor,
    '--sl-sidebar-bg': tokens.sidebarBg,
    '--sl-sidebar-text': tokens.sidebarText,
    '--sl-navbar-bg': tokens.navbarBg,
    '--sl-navbar-text': tokens.navbarText,
    '--sl-hero-bg': tokens.heroBg,
    '--sl-footer-bg': tokens.footerBg,
    '--sl-footer-text': tokens.footerText,
    '--sl-font-sans': sansStack,
    '--sl-font-display': displayStack,
    '--font-sans': sansStack,
    '--font-display': displayStack,
    '--brand-primary': tokens.primaryColor,
    '--brand-electric': tokens.secondaryColor,
    '--brand-purple': tokens.secondaryColor,
    '--brand-bg': tokens.backgroundColor,
    '--sl-radius-sm': radius.sm,
    '--sl-radius-md': radius.md,
    '--sl-radius-lg': radius.lg,
    '--sl-radius-xl': radius.xl,
    '--sl-shadow-card': shadows.card,
    '--sl-shadow-elevated': shadows.elevated,
  };
}

export function normalizeWebsiteThemesCatalog(rawList?: unknown): WebsiteTheme[] {
  const map = new Map<string, WebsiteTheme>();
  for (const builtIn of BUILT_IN_WEBSITE_THEMES) {
    map.set(builtIn.id, { ...builtIn, tokens: { ...builtIn.tokens } });
  }
  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<WebsiteTheme>;
      const id = String(obj.id || '').trim();
      if (!id) continue;
      const builtInBase = map.get(id);
      const baseTokens = builtInBase?.tokens || BUILT_IN_WEBSITE_THEMES[0].tokens;
      map.set(id, {
        id,
        name: String(obj.name || builtInBase?.name || 'Custom Theme').slice(0, 80),
        description: String(obj.description || builtInBase?.description || '').slice(0, 400),
        category: (obj.category || builtInBase?.category || 'Custom') as WebsiteTheme['category'],
        thumbnailUrl: String(obj.thumbnailUrl || builtInBase?.thumbnailUrl || thumbShortlinkuDefault),
        enabled: id === DEFAULT_THEME_ID ? true : obj.enabled !== false,
        isBuiltIn: Boolean(builtInBase || obj.isBuiltIn),
        isDefault: Boolean(obj.isDefault),
        tokens: {
          ...baseTokens,
          ...(obj.tokens || {}),
        },
        createdAt: String(obj.createdAt || builtInBase?.createdAt || new Date().toISOString()),
        updatedAt: String(obj.updatedAt || builtInBase?.updatedAt || new Date().toISOString()),
      });
    }
  }
  return Array.from(map.values());
}

// Legacy exports kept compatible for any existing callers
export interface ThemePresetConfig {
  id: ThemePresetId;
  name: string;
  tagline: string;
  description: string;
  previewImage: string;
  swatches: [string, string, string];
  classes: {
    pageBg: string;
    headerBg: string;
    heroBg: string;
    heroTitle: string;
    heroSubtext: string;
    primaryBtn: string;
    accentText: string;
    sectionAltBg: string;
    cardSurface: string;
    footerBg: string;
    fontDisplay: string;
  };
}

export const THEME_PRESETS: ThemePresetConfig[] = BUILT_IN_WEBSITE_THEMES.map((wt) => ({
  id: wt.id as ThemePresetId,
  name: wt.name,
  tagline: wt.category,
  description: wt.description,
  previewImage: wt.thumbnailUrl,
  swatches: [wt.tokens.backgroundColor, wt.tokens.primaryColor, wt.tokens.secondaryColor],
  classes: {
    pageBg: '',
    headerBg: '',
    heroBg: '',
    heroTitle: '',
    heroSubtext: '',
    primaryBtn: '',
    accentText: '',
    sectionAltBg: '',
    cardSurface: '',
    footerBg: '',
    fontDisplay: wt.tokens.displayFontFamily === 'Playfair Display' ? 'font-serif' : '',
  },
}));

export function getThemePresetConfig(id?: ThemePresetId | string): ThemePresetConfig {
  const resolved = resolveWebsiteThemeId(id);
  return THEME_PRESETS.find((t) => t.id === resolved) || THEME_PRESETS[0];
}
