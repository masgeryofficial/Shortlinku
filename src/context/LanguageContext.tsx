import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ALL_LANGUAGES,
  LanguageOption,
  getLanguageOption,
  lookupBuiltinTranslation,
} from '../lib/i18n';

const LANG_STORAGE_KEY = 'shortlinku_lang';
const TR_CACHE_STORAGE_KEY = 'shortlinku_tr_cache_v1';

interface LanguageContextValue {
  language: string;
  currentLanguage: LanguageOption;
  languages: LanguageOption[];
  setLanguage: (code: string) => void;
  t: (indonesianText: string) => string;
  isTranslating: boolean;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function readInitialLanguage(): string {
  if (typeof window === 'undefined') return 'id';
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved && ALL_LANGUAGES.some((l) => l.code === saved)) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'id';
}

function readPersistentCache(): Record<string, Record<string, string>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(TR_CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    // ignore cache parse errors
  }
  return {};
}

function writePersistentCache(cache: Record<string, Record<string, string>>) {
  if (typeof window === 'undefined') return;
  try {
    // Keep cache compact per language (max ~450 entries per language)
    const compacted: Record<string, Record<string, string>> = {};
    for (const [lang, entries] of Object.entries(cache)) {
      if (!entries || typeof entries !== 'object') continue;
      const pairs = Object.entries(entries).slice(-450);
      compacted[lang] = Object.fromEntries(pairs);
    }
    window.localStorage.setItem(TR_CACHE_STORAGE_KEY, JSON.stringify(compacted));
  } catch {
    // ignore storage quota errors
  }
}

const SKIP_TAG_NAMES = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'CODE',
  'PRE',
  'SVG',
  'TEXTAREA',
  'CANVAS',
  'VIDEO',
  'AUDIO',
]);

function shouldSkipElement(el: Element | null): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (SKIP_TAG_NAMES.has(cur.tagName)) return true;
    if (
      cur.classList?.contains('notranslate') ||
      cur.getAttribute('data-no-translate') === 'true' ||
      cur.getAttribute('translate') === 'no' ||
      cur.getAttribute('contenteditable') === 'true'
    ) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function isNonTranslatableLiteral(trimmed: string): boolean {
  if (!trimmed || trimmed.length < 2 || trimmed.length > 600) return true;
  if (/^[\d\s.,$€£¥Rp+\-/:()@#·•*=_|~!?<>[\]{}%&]+$/i.test(trimmed)) return true;
  if (/^https?:\/\//i.test(trimmed) || /^www\./i.test(trimmed)) return true;
  if (/^\/[a-z0-9/_-]{1,64}$/i.test(trimmed) || /^direct\/[a-z0-9_-]+$/i.test(trimmed)) return true;
  if (/^@[a-z0-9_.-]+$/i.test(trimmed)) return true;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return true;
  if (/^(TRK|INV|SL|PUB|USR|CMP|LNK|DL|WDR|TOP)[-_][A-Z0-9_-]+$/i.test(trimmed)) return true;
  if (/<[a-z][^>]*>/i.test(trimmed) || (/^\{[\s\S]*\}$/.test(trimmed) && trimmed.includes('"'))) return true;
  if (/^\d{1,4}x\d{1,4}$/i.test(trimmed)) return true;
  return false;
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<string>(() => readInitialLanguage());
  const [isTranslating, setIsTranslating] = useState(false);

  const cacheRef = useRef<Record<string, Record<string, string>>>(readPersistentCache());
  const attemptedRef = useRef<Record<string, Set<string>>>({});
  const sourceTextMapRef = useRef(new WeakMap<Text, string>());
  const appliedTextMapRef = useRef(new WeakMap<Text, string>());
  const attrSourceMapRef = useRef(
    new WeakMap<Element, { placeholder?: string; title?: string; ariaLabel?: string }>()
  );
  const attrAppliedMapRef = useRef(
    new WeakMap<Element, { placeholder?: string; title?: string; ariaLabel?: string }>()
  );
  const activeLangRef = useRef<string>(language);
  const debounceTimerRef = useRef<number | null>(null);
  const batchFlushTimerRef = useRef<number | null>(null);
  const pendingTextsRef = useRef<Set<string>>(new Set());
  const activeFetchesRef = useRef(0);

  activeLangRef.current = language;

  const currentLanguage = useMemo(() => getLanguageOption(language), [language]);

  const setLanguage = useCallback((code: string) => {
    const valid = ALL_LANGUAGES.some((l) => l.code === code) ? code : 'id';
    pendingTextsRef.current.clear();
    setLanguageState(valid);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, valid);
    } catch {
      // ignore storage errors
    }
  }, []);

  const lookupTranslation = useCallback(
    (rawText: string, langCode: string): string | null => {
      if (!rawText || langCode === 'id') return rawText;
      const trimmed = rawText.trim();
      if (!trimmed) return null;
      const builtin = lookupBuiltinTranslation(trimmed, langCode);
      if (builtin) return builtin;
      const cached = cacheRef.current[langCode]?.[trimmed];
      if (cached) return cached;
      return null;
    },
    []
  );

  const t = useCallback(
    (indonesianText: string): string => {
      if (language === 'id') return indonesianText;
      const found = lookupTranslation(indonesianText, language);
      return found || indonesianText;
    },
    [language, lookupTranslation]
  );

  const flushPendingTranslations = useCallback(async (targetLang: string) => {
    if (targetLang === 'id') return;
    const allPending = Array.from(pendingTextsRef.current);
    pendingTextsRef.current.clear();
    if (allPending.length === 0) return;

    if (!attemptedRef.current[targetLang]) {
      attemptedRef.current[targetLang] = new Set();
    }
    const attempted = attemptedRef.current[targetLang];

    const toFetch = allPending.filter((txt) => {
      if (attempted.has(txt)) return false;
      if (lookupBuiltinTranslation(txt, targetLang)) return false;
      if (cacheRef.current[targetLang]?.[txt]) return false;
      return true;
    });

    if (toFetch.length === 0) return;
    toFetch.forEach((txt) => attempted.add(txt));

    activeFetchesRef.current += 1;
    setIsTranslating(true);

    try {
      // Process in batches of 35
      for (let i = 0; i < toFetch.length; i += 35) {
        if (activeLangRef.current !== targetLang) break;
        const chunk = toFetch.slice(i, i + 35);
        const resp = await fetch('/api/public/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetLang, texts: chunk }),
        });
        if (!resp.ok) continue;
        const data = await resp.json();
        const map: Record<string, string> = data?.translations || {};
        if (!cacheRef.current[targetLang]) {
          cacheRef.current[targetLang] = {};
        }
        let added = false;
        for (const [orig, trans] of Object.entries(map)) {
          if (typeof trans === 'string' && trans.trim()) {
            cacheRef.current[targetLang][orig] = trans.trim();
            added = true;
          }
        }
        if (added) {
          writePersistentCache(cacheRef.current);
          if (activeLangRef.current === targetLang) {
            applyTreeRef.current?.(targetLang);
          }
        }
      }
    } catch {
      // Ignore network errors silently; built-in dictionaries remain active
    } finally {
      activeFetchesRef.current = Math.max(0, activeFetchesRef.current - 1);
      if (activeFetchesRef.current === 0) {
        setIsTranslating(false);
      }
    }
  }, []);

  const applyTreeRef = useRef<((targetLang: string) => void) | null>(null);

  const applyTranslationsToDOM = useCallback(
    (targetLang: string) => {
      if (typeof document === 'undefined' || !document.body) return;

      const sourceMap = sourceTextMapRef.current;
      const appliedMap = appliedTextMapRef.current;
      const attrSourceMap = attrSourceMapRef.current;
      const attrAppliedMap = attrAppliedMapRef.current;

      // 1. Walk all Text nodes safely
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node: Node | null = walker.nextNode();
      while (node) {
        const textNode = node as Text;
        const parentEl = textNode.parentElement;
        if (parentEl && !shouldSkipElement(parentEl)) {
          const currentVal = textNode.nodeValue || '';
          const lastApplied = appliedMap.get(textNode);

          // Record or refresh source string if React updated it dynamically
          let orig = sourceMap.get(textNode);
          if (orig === undefined) {
            orig = currentVal;
            sourceMap.set(textNode, orig);
          } else if (lastApplied !== undefined && currentVal !== lastApplied && currentVal !== orig) {
            // React intentionally wrote a new source value into this node
            orig = currentVal;
            sourceMap.set(textNode, orig);
          }

          if (targetLang === 'id') {
            if (currentVal !== orig) {
              appliedMap.set(textNode, orig);
              textNode.nodeValue = orig;
            }
          } else {
            const leading = orig.match(/^\s*/)?.[0] || '';
            const trailing = orig.match(/\s*$/)?.[0] || '';
            const trimmed = orig.trim();

            if (!isNonTranslatableLiteral(trimmed)) {
              const translated = lookupTranslation(trimmed, targetLang);
              if (translated) {
                const nextVal = `${leading}${translated}${trailing}`;
                if (currentVal !== nextVal) {
                  appliedMap.set(textNode, nextVal);
                  textNode.nodeValue = nextVal;
                }
              } else {
                // Ensure node reflects original until translation arrives
                if (lastApplied !== undefined && currentVal === lastApplied && currentVal !== orig) {
                  appliedMap.set(textNode, orig);
                  textNode.nodeValue = orig;
                }
                if (!attemptedRef.current[targetLang]?.has(trimmed)) {
                  pendingTextsRef.current.add(trimmed);
                }
              }
            }
          }
        }
        node = walker.nextNode();
      }

      // 2. Walk key translatable attributes (placeholder, title, aria-label)
      const attrEls = document.body.querySelectorAll('[placeholder], [title], [aria-label]');
      attrEls.forEach((el) => {
        if (shouldSkipElement(el)) return;
        let origAttrs = attrSourceMap.get(el);
        const appliedAttrs = attrAppliedMap.get(el) || {};

        if (!origAttrs) {
          origAttrs = {
            placeholder: el.getAttribute('placeholder') ?? undefined,
            title: el.getAttribute('title') ?? undefined,
            ariaLabel: el.getAttribute('aria-label') ?? undefined,
          };
          attrSourceMap.set(el, origAttrs);
        } else {
          const curPh = el.getAttribute('placeholder') ?? undefined;
          const curTi = el.getAttribute('title') ?? undefined;
          const curAr = el.getAttribute('aria-label') ?? undefined;
          if (curPh !== undefined && curPh !== appliedAttrs.placeholder && curPh !== origAttrs.placeholder) {
            origAttrs.placeholder = curPh;
          }
          if (curTi !== undefined && curTi !== appliedAttrs.title && curTi !== origAttrs.title) {
            origAttrs.title = curTi;
          }
          if (curAr !== undefined && curAr !== appliedAttrs.ariaLabel && curAr !== origAttrs.ariaLabel) {
            origAttrs.ariaLabel = curAr;
          }
        }

        const handleAttr = (attrName: 'placeholder' | 'title' | 'aria-label', origVal: string | undefined, key: 'placeholder' | 'title' | 'ariaLabel') => {
          if (!origVal) return;
          const currentAttr = el.getAttribute(attrName);
          if (targetLang === 'id') {
            if (currentAttr !== origVal) {
              appliedAttrs[key] = origVal;
              el.setAttribute(attrName, origVal);
            }
            return;
          }
          const trimmed = origVal.trim();
          if (isNonTranslatableLiteral(trimmed)) return;
          const translated = lookupTranslation(trimmed, targetLang);
          if (translated) {
            if (currentAttr !== translated) {
              appliedAttrs[key] = translated;
              el.setAttribute(attrName, translated);
            }
          } else if (!attemptedRef.current[targetLang]?.has(trimmed)) {
            pendingTextsRef.current.add(trimmed);
          }
        };

        handleAttr('placeholder', origAttrs.placeholder, 'placeholder');
        handleAttr('title', origAttrs.title, 'title');
        handleAttr('aria-label', origAttrs.ariaLabel, 'ariaLabel');
        attrAppliedMap.set(el, appliedAttrs);
      });

      if (targetLang !== 'id' && pendingTextsRef.current.size > 0) {
        if (batchFlushTimerRef.current) {
          window.clearTimeout(batchFlushTimerRef.current);
        }
        batchFlushTimerRef.current = window.setTimeout(() => {
          void flushPendingTranslations(targetLang);
        }, 70);
      }
    },
    [flushPendingTranslations, lookupTranslation]
  );

  applyTreeRef.current = applyTranslationsToDOM;

  // Sync <html lang> and dir and run initial pass on language switch
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = currentLanguage.code;
      document.documentElement.dir = currentLanguage.dir === 'rtl' ? 'rtl' : 'ltr';
    }
    applyTranslationsToDOM(language);
  }, [language, currentLanguage, applyTranslationsToDOM]);

  // Observe dynamic React DOM updates (tab changes, modals, async data loads)
  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;

    const schedulePass = () => {
      if (activeLangRef.current === 'id') return;
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        applyTreeRef.current?.(activeLangRef.current);
      }, 45);
    };

    const observer = new MutationObserver((mutations) => {
      if (activeLangRef.current === 'id') return;
      let shouldRun = false;
      for (const m of mutations) {
        if (m.type === 'childList' && m.addedNodes.length > 0) {
          shouldRun = true;
          break;
        }
        if (m.type === 'characterData') {
          const textNode = m.target as Text;
          const applied = appliedTextMapRef.current.get(textNode);
          if (textNode.nodeValue !== applied) {
            shouldRun = true;
            break;
          }
        }
      }
      if (shouldRun) schedulePass();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => {
      observer.disconnect();
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
      if (batchFlushTimerRef.current) window.clearTimeout(batchFlushTimerRef.current);
    };
  }, []);

  return (
    <LanguageContext.Provider
      value={{
        language,
        currentLanguage,
        languages: ALL_LANGUAGES,
        setLanguage,
        t,
        isTranslating,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return ctx;
}
