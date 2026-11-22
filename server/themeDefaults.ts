export const DEFAULT_THEME_ID = 'shortlinku-default';

export type ServerThemeCategory =
  | 'Minimalist'
  | 'Dark Mode'
  | 'Corporate'
  | 'Futuristic'
  | 'Creative'
  | 'Luxury'
  | 'Custom';

export interface ServerThemeTokens {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  surfaceColor: string;
  surfaceMutedColor: string;
  textColor: string;
  textMutedColor: string;
  borderColor: string;
  sidebarBg: string;
  sidebarText: string;
  navbarBg: string;
  navbarText: string;
  heroBg: string;
  footerBg: string;
  footerText: string;
  fontFamily: string;
  displayFontFamily: string;
  radiusScale: 'sharp' | 'rounded' | 'soft' | 'pill';
  shadowScale: 'none' | 'subtle' | 'elevated' | 'glow';
  sidebarStyle: 'solid' | 'translucent' | 'bordered' | 'dark-accent';
  navbarStyle: 'solid' | 'glass' | 'minimal' | 'gradient';
  layoutStyle: 'minimal' | 'dark-pro' | 'corporate' | 'galaxy-glass' | 'creative-bold' | 'luxury-exec';
  colorMode: 'light' | 'dark';
}

export interface ServerWebsiteTheme {
  id: string;
  name: string;
  description: string;
  category: ServerThemeCategory;
  thumbnailUrl: string;
  thumbnailDataUrl?: string;
  enabled: boolean;
  isBuiltIn: boolean;
  isDefault: boolean;
  tokens: ServerThemeTokens;
  createdAt: string;
  updatedAt: string;
}

export interface ServerThemeState {
  activeThemeId: string;
  defaultThemeId: string;
  customOverrides: Partial<ServerThemeTokens>;
  themes: Record<string, ServerWebsiteTheme>;
  updatedBy?: string;
  updatedAt: string;
}

export const BUILT_IN_THEME_DEFINITIONS: ServerWebsiteTheme[] = [
  {
    id: 'shortlinku-default',
    name: 'Shortlinku Default',
    description:
      'Tema bawaan resmi Shortlinku dengan palet putih bersih, biru kobalt, dan aksen indigo. Minimalis, modern, dan optimal untuk keterbacaan tabel CPM serta formulir shortlink.',
    category: 'Minimalist',
    thumbnailUrl: '',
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
    thumbnailUrl: '',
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
    thumbnailUrl: '',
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
    thumbnailUrl: '',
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
    thumbnailUrl: '',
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
    thumbnailUrl: '',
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

const VALID_CATEGORIES = new Set<ServerThemeCategory>([
  'Minimalist',
  'Dark Mode',
  'Corporate',
  'Futuristic',
  'Creative',
  'Luxury',
  'Custom',
]);
const VALID_RADIUS = new Set(['sharp', 'rounded', 'soft', 'pill']);
const VALID_SHADOW = new Set(['none', 'subtle', 'elevated', 'glow']);
const VALID_SIDEBAR = new Set(['solid', 'translucent', 'bordered', 'dark-accent']);
const VALID_NAVBAR = new Set(['solid', 'glass', 'minimal', 'gradient']);
const VALID_LAYOUT = new Set(['minimal', 'dark-pro', 'corporate', 'galaxy-glass', 'creative-bold', 'luxury-exec']);
const VALID_COLOR_MODE = new Set(['light', 'dark']);

export function resolveServerThemeId(rawId?: string | null): string {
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

export function sanitizeThemeTokens(
  raw: any,
  fallback: ServerThemeTokens = BUILT_IN_THEME_DEFINITIONS[0].tokens
): ServerThemeTokens {
  const src = raw && typeof raw === 'object' ? raw : {};
  const str = (key: keyof ServerThemeTokens, max = 160) => {
    const v = src[key];
    return typeof v === 'string' && v.trim().length >= 2 ? v.trim().slice(0, max) : String(fallback[key]);
  };
  return {
    primaryColor: str('primaryColor', 32),
    secondaryColor: str('secondaryColor', 32),
    accentColor: str('accentColor', 32),
    backgroundColor: str('backgroundColor', 64),
    surfaceColor: str('surfaceColor', 64),
    surfaceMutedColor: str('surfaceMutedColor', 64),
    textColor: str('textColor', 32),
    textMutedColor: str('textMutedColor', 32),
    borderColor: str('borderColor', 64),
    sidebarBg: str('sidebarBg', 160),
    sidebarText: str('sidebarText', 32),
    navbarBg: str('navbarBg', 200),
    navbarText: str('navbarText', 32),
    heroBg: str('heroBg', 200),
    footerBg: str('footerBg', 160),
    footerText: str('footerText', 32),
    fontFamily: str('fontFamily', 64),
    displayFontFamily: str('displayFontFamily', 64),
    radiusScale: VALID_RADIUS.has(src.radiusScale) ? src.radiusScale : fallback.radiusScale,
    shadowScale: VALID_SHADOW.has(src.shadowScale) ? src.shadowScale : fallback.shadowScale,
    sidebarStyle: VALID_SIDEBAR.has(src.sidebarStyle) ? src.sidebarStyle : fallback.sidebarStyle,
    navbarStyle: VALID_NAVBAR.has(src.navbarStyle) ? src.navbarStyle : fallback.navbarStyle,
    layoutStyle: VALID_LAYOUT.has(src.layoutStyle) ? src.layoutStyle : fallback.layoutStyle,
    colorMode: VALID_COLOR_MODE.has(src.colorMode) ? src.colorMode : fallback.colorMode,
  };
}

export function sanitizePartialThemeOverrides(raw: any): Partial<ServerThemeTokens> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Partial<ServerThemeTokens> = {};
  const strKeys: (keyof ServerThemeTokens)[] = [
    'primaryColor',
    'secondaryColor',
    'accentColor',
    'backgroundColor',
    'surfaceColor',
    'surfaceMutedColor',
    'textColor',
    'textMutedColor',
    'borderColor',
    'sidebarBg',
    'sidebarText',
    'navbarBg',
    'navbarText',
    'heroBg',
    'footerBg',
    'footerText',
    'fontFamily',
    'displayFontFamily',
  ];
  for (const k of strKeys) {
    if (typeof raw[k] === 'string' && raw[k].trim().length >= 2) {
      (out as any)[k] = raw[k].trim().slice(0, 180);
    }
  }
  if (VALID_RADIUS.has(raw.radiusScale)) out.radiusScale = raw.radiusScale;
  if (VALID_SHADOW.has(raw.shadowScale)) out.shadowScale = raw.shadowScale;
  if (VALID_SIDEBAR.has(raw.sidebarStyle)) out.sidebarStyle = raw.sidebarStyle;
  if (VALID_NAVBAR.has(raw.navbarStyle)) out.navbarStyle = raw.navbarStyle;
  if (VALID_LAYOUT.has(raw.layoutStyle)) out.layoutStyle = raw.layoutStyle;
  if (VALID_COLOR_MODE.has(raw.colorMode)) out.colorMode = raw.colorMode;
  return out;
}

export function sanitizeThemeCategory(cat: any): ServerThemeCategory {
  return VALID_CATEGORIES.has(cat) ? cat : 'Custom';
}

export function createDefaultThemeState(existing?: Partial<ServerThemeState> | null): ServerThemeState {
  const themes: Record<string, ServerWebsiteTheme> = {};
  for (const builtIn of BUILT_IN_THEME_DEFINITIONS) {
    themes[builtIn.id] = {
      ...builtIn,
      tokens: { ...builtIn.tokens },
    };
  }
  if (existing?.themes && typeof existing.themes === 'object') {
    for (const [id, rawItem] of Object.entries(existing.themes)) {
      if (!rawItem || typeof rawItem !== 'object' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) continue;
      const builtInBase = themes[id];
      themes[id] = {
        id,
        name: String(rawItem.name || builtInBase?.name || 'Custom Theme').slice(0, 80),
        description: String(rawItem.description || builtInBase?.description || '').slice(0, 500),
        category: sanitizeThemeCategory(rawItem.category || builtInBase?.category),
        thumbnailUrl: String(rawItem.thumbnailUrl || '').slice(0, 350000),
        ...(rawItem.thumbnailDataUrl ? { thumbnailDataUrl: String(rawItem.thumbnailDataUrl).slice(0, 350000) } : {}),
        enabled: id === DEFAULT_THEME_ID ? true : rawItem.enabled !== false,
        isBuiltIn: Boolean(builtInBase),
        isDefault: Boolean(rawItem.isDefault),
        tokens: sanitizeThemeTokens(rawItem.tokens, builtInBase?.tokens || BUILT_IN_THEME_DEFINITIONS[0].tokens),
        createdAt: String(rawItem.createdAt || builtInBase?.createdAt || new Date().toISOString()),
        updatedAt: String(rawItem.updatedAt || builtInBase?.updatedAt || new Date().toISOString()),
      };
    }
  }
  const defaultThemeId = themes[resolveServerThemeId(existing?.defaultThemeId)]
    ? resolveServerThemeId(existing?.defaultThemeId)
    : DEFAULT_THEME_ID;
  for (const t of Object.values(themes)) {
    t.isDefault = t.id === defaultThemeId;
  }
  const candidateActive = resolveServerThemeId(existing?.activeThemeId || defaultThemeId);
  const activeThemeId = themes[candidateActive] && themes[candidateActive].enabled ? candidateActive : defaultThemeId;
  return {
    activeThemeId,
    defaultThemeId,
    customOverrides: sanitizePartialThemeOverrides(existing?.customOverrides),
    themes,
    updatedBy: existing?.updatedBy || '',
    updatedAt: String(existing?.updatedAt || new Date().toISOString()),
  };
}
