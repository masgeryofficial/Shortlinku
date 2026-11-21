import { ThemePresetId } from '../types';
import previewCobalt from '../assets/images/theme_preview_cobalt_1794666011734.jpg';
import previewMidnight from '../assets/images/theme_preview_midnight_1794666013620.jpg';
import previewEmerald from '../assets/images/theme_preview_emerald_1794666013295.jpg';
import previewEditorial from '../assets/images/theme_preview_editorial_1794666013660.jpg';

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

export const THEME_PRESETS: ThemePresetConfig[] = [
  {
    id: 'classic_cobalt',
    name: 'Classic Cobalt (Default)',
    tagline: 'Bersih · Korporat · Trustworthy',
    description:
      'Tampilan terang bergaya Swiss yang mengutamakan keterbacaan tabel CPM, formulir shortener cepat, dan aksen biru kobalt profesional.',
    previewImage: previewCobalt,
    swatches: ['#F8FAFC', '#1D4ED8', '#0F172A'],
    classes: {
      pageBg: 'bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100',
      headerBg: 'bg-white/95 dark:bg-slate-900/95 border-slate-200 dark:border-slate-800',
      heroBg: 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800',
      heroTitle: 'text-slate-900 dark:text-white',
      heroSubtext: 'text-slate-600 dark:text-slate-300',
      primaryBtn: 'bg-blue-700 hover:bg-blue-800 text-white',
      accentText: 'text-blue-700 dark:text-blue-400',
      sectionAltBg: 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800',
      cardSurface: 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800',
      footerBg: 'bg-slate-900 dark:bg-slate-950 text-slate-300 border-slate-800',
      fontDisplay: '',
    },
  },
  {
    id: 'midnight_obsidian',
    name: 'Midnight Obsidian',
    tagline: 'Modern Tech · High Contrast Dark',
    description:
      'Estetika gelap elegan dengan latar obsidian pekat dan aksen indigo-cyan bercahaya lembut untuk kreator teknologi dan developer.',
    previewImage: previewMidnight,
    swatches: ['#090D16', '#4F46E5', '#22D3EE'],
    classes: {
      pageBg: 'bg-slate-950 text-slate-100',
      headerBg: 'bg-slate-950/95 border-slate-800 text-slate-100',
      heroBg: 'bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 border-slate-800 text-slate-100',
      heroTitle: 'text-white',
      heroSubtext: 'text-slate-300',
      primaryBtn: 'bg-indigo-600 hover:bg-indigo-500 text-white',
      accentText: 'text-cyan-400',
      sectionAltBg: 'bg-slate-900 border-slate-800 text-slate-100',
      cardSurface: 'bg-slate-900/90 border-slate-800 text-slate-100',
      footerBg: 'bg-black text-slate-300 border-slate-800',
      fontDisplay: '',
    },
  },
  {
    id: 'emerald_fintech',
    name: 'Emerald Fintech',
    tagline: 'Fintech Crisp · Pertumbuhan Monetisasi',
    description:
      'Permukaan putih hangat dipadukan hijau zamrud finansial yang menonjolkan metrik pendapatan publisher dan jaringan pengiklan.',
    previewImage: previewEmerald,
    swatches: ['#F6F9F7', '#047857', '#064E3B'],
    classes: {
      pageBg: 'bg-[#F6F9F7] dark:bg-slate-950 text-slate-900 dark:text-slate-100',
      headerBg: 'bg-white/95 dark:bg-slate-900/95 border-emerald-100 dark:border-slate-800',
      heroBg: 'bg-white dark:bg-slate-900 border-emerald-100 dark:border-slate-800',
      heroTitle: 'text-emerald-950 dark:text-white',
      heroSubtext: 'text-slate-600 dark:text-slate-300',
      primaryBtn: 'bg-emerald-700 hover:bg-emerald-800 text-white',
      accentText: 'text-emerald-700 dark:text-emerald-400',
      sectionAltBg: 'bg-white dark:bg-slate-900 border-emerald-100 dark:border-slate-800',
      cardSurface: 'bg-white dark:bg-slate-900 border-emerald-200/70 dark:border-slate-800',
      footerBg: 'bg-emerald-950 dark:bg-slate-950 text-emerald-100 border-emerald-900',
      fontDisplay: '',
    },
  },
  {
    id: 'editorial_warm',
    name: 'Warm Editorial',
    tagline: 'Alabaster · Serif Publikasi · Terakota',
    description:
      'Nuansa kertas alabaster hangat dan aksen terakota klasik yang ideal untuk jaringan blog, majalah daring, dan monetisasi artikel.',
    previewImage: previewEditorial,
    swatches: ['#FBF9F5', '#9A3412', '#1C1917'],
    classes: {
      pageBg: 'bg-[#FBF9F5] dark:bg-stone-950 text-stone-900 dark:text-stone-100',
      headerBg: 'bg-[#FBF9F5]/95 dark:bg-stone-900/95 border-stone-200 dark:border-stone-800',
      heroBg: 'bg-[#F7F4EE] dark:bg-stone-900 border-stone-200 dark:border-stone-800',
      heroTitle: 'text-stone-900 dark:text-stone-50 font-serif',
      heroSubtext: 'text-stone-600 dark:text-stone-300',
      primaryBtn: 'bg-amber-800 hover:bg-amber-900 text-white',
      accentText: 'text-amber-800 dark:text-amber-400',
      sectionAltBg: 'bg-[#F7F4EE] dark:bg-stone-900 border-stone-200 dark:border-stone-800',
      cardSurface: 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-800',
      footerBg: 'bg-stone-900 dark:bg-stone-950 text-stone-300 border-stone-800',
      fontDisplay: 'font-serif',
    },
  },
];

export function getThemePresetConfig(id?: ThemePresetId | string): ThemePresetConfig {
  return THEME_PRESETS.find((t) => t.id === id) || THEME_PRESETS[0];
}
