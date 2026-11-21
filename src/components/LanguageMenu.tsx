import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Globe, Search, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { POPULAR_LANGUAGE_CODES } from '../lib/i18n';

interface LanguageMenuProps {
  variant?: 'header' | 'sidebar' | 'footer';
  inverted?: boolean;
  compact?: boolean;
  onSelectComplete?: () => void;
}

export function LanguageMenu({
  variant = 'header',
  inverted = false,
  compact = false,
  onSelectComplete,
}: LanguageMenuProps) {
  const { language, currentLanguage, languages, setLanguage, t, isTranslating } = useLanguage();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const filteredLanguages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return languages;
    return languages.filter(
      (lang) =>
        lang.nativeName.toLowerCase().includes(q) ||
        lang.name.toLowerCase().includes(q) ||
        lang.code.toLowerCase().includes(q) ||
        lang.shortCode.toLowerCase().includes(q) ||
        lang.region.toLowerCase().includes(q)
    );
  }, [languages, query]);

  const popularLanguages = useMemo(
    () =>
      POPULAR_LANGUAGE_CODES.map((code) => languages.find((l) => l.code === code)).filter(
        (l): l is NonNullable<typeof l> => Boolean(l)
      ),
    [languages]
  );

  const handleChoose = (code: string) => {
    setLanguage(code);
    setOpen(false);
    setQuery('');
    onSelectComplete?.();
  };

  return (
    <>
      {variant === 'sidebar' && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t('Semua Bahasa')}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100/80 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Globe className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
            <span className="truncate">{t('Semua Bahasa')}</span>
          </span>
          <span className="notranslate text-[10px] font-mono uppercase text-slate-600 dark:text-slate-300 shrink-0 flex items-center gap-1">
            <span>{currentLanguage.shortCode}</span>
            <ChevronDown className="w-3 h-3" />
          </span>
        </button>
      )}

      {variant === 'footer' && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t('Semua Bahasa')}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900/70 hover:bg-slate-800 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Globe className="w-3.5 h-3.5 text-blue-400 shrink-0" />
          <span>{t('Semua Bahasa')}:</span>
          <span className="notranslate font-semibold text-white">{currentLanguage.nativeName}</span>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>
      )}

      {variant === 'header' && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t('Semua Bahasa')}
          title={`${t('Semua Bahasa')}: ${currentLanguage.nativeName}`}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            inverted
              ? 'border-slate-700 bg-slate-900/80 text-slate-100 hover:bg-slate-800'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
          }`}
        >
          <Globe className={`w-3.5 h-3.5 shrink-0 ${isTranslating ? 'animate-spin text-blue-600 dark:text-blue-400' : 'text-blue-700 dark:text-blue-400'}`} />
          <span className="notranslate font-mono text-[11px] font-semibold uppercase">{currentLanguage.shortCode}</span>
          {!compact && (
            <span className="hidden sm:inline max-w-[110px] truncate notranslate">
              {currentLanguage.nativeName}
            </span>
          )}
          <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
        </button>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[110] bg-slate-900/60 dark:bg-black/75 backdrop-blur-[1px] flex items-center justify-center p-4"
            onClick={() => setOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="language-selector-title"
          >
            <div
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden text-slate-900 dark:text-slate-100"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
                    <Globe className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  </div>
                  <div className="min-w-0">
                    <h2 id="language-selector-title" className="text-base font-bold text-slate-900 dark:text-white truncate">
                      {t('Semua Bahasa')} ({languages.length})
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {t('Pilih Bahasa')} · <span className="notranslate font-semibold text-blue-700 dark:text-blue-400">{currentLanguage.nativeName}</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={t('Tutup')}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Search Input */}
              <div className="px-6 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('Cari bahasa...')}
                    className="w-full pl-10 pr-4 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              {/* Language List */}
              <div className="flex-1 overflow-y-auto p-6 space-y-5">
                {!query.trim() && (
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Bahasa Populer
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {popularLanguages.map((lang) => {
                        const active = language === lang.code;
                        return (
                          <button
                            key={`pop-${lang.code}`}
                            type="button"
                            onClick={() => handleChoose(lang.code)}
                            className={`notranslate px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                              active
                                ? 'border-blue-700 bg-blue-50/80 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300'
                                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">{lang.nativeName}</p>
                              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono uppercase">{lang.shortCode}</p>
                            </div>
                            {active && <Check className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {t('Semua Bahasa')} ({filteredLanguages.length})
                  </p>
                  {filteredLanguages.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                      Bahasa tidak ditemukan. Coba kata kunci lain (mis. English, Arabic, 日本語, Jawa).
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {filteredLanguages.map((lang) => {
                        const active = language === lang.code;
                        return (
                          <button
                            key={lang.code}
                            type="button"
                            onClick={() => handleChoose(lang.code)}
                            className={`notranslate px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                              active
                                ? 'border-blue-700 bg-blue-50/80 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200'
                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400 shrink-0">
                                  {lang.shortCode}
                                </span>
                                <span className="text-xs font-semibold truncate">{lang.nativeName}</span>
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {lang.name} · {lang.region}
                              </p>
                            </div>
                            {active && <Check className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
