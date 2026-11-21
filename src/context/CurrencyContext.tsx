import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { CurrencyCode, PlatformSettings } from '../types';
import { DEFAULT_PLATFORM_SETTINGS } from '../lib/defaults';

export interface CurrencyMeta {
  code: CurrencyCode;
  symbol: string;
  label: string;
  locale: string;
  decimals: number;
}

export const SUPPORTED_CURRENCIES: CurrencyMeta[] = [
  { code: 'USD', symbol: '$', label: 'US Dollar', locale: 'en-US', decimals: 2 },
  { code: 'IDR', symbol: 'Rp', label: 'Indonesian Rupiah', locale: 'id-ID', decimals: 0 },
  { code: 'EUR', symbol: '€', label: 'Euro', locale: 'de-DE', decimals: 2 },
  { code: 'GBP', symbol: '£', label: 'British Pound', locale: 'en-GB', decimals: 2 },
  { code: 'SGD', symbol: 'S$', label: 'Singapore Dollar', locale: 'en-SG', decimals: 2 },
];

const CURRENCY_STORAGE_KEY = 'shortlinku_currency_code';
const FX_CACHE_STORAGE_KEY = 'shortlinku_fx_rates_cache_v1';
const FX_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const EXTERNAL_FX_API_URL = 'https://open.er-api.com/v6/latest/USD';

type RatesMap = Record<CurrencyCode, number>;

interface FxCacheRecord {
  rates: RatesMap;
  updatedAt: string;
  cachedAtMs: number;
  source: 'external_api' | 'platform';
}

interface CurrencyContextValue {
  currency: CurrencyCode;
  setCurrency: (code: CurrencyCode) => void;
  hasExplicitPreference: boolean;
  rates: RatesMap;
  ratesUpdatedAt: string | null;
  ratesSource: 'external_api' | 'cache' | 'platform';
  refreshRates: () => Promise<void>;
  convertFromUsd: (usdAmount: number, target?: CurrencyCode) => number;
  convertToUsd: (amount: number, source?: CurrencyCode) => number;
  formatMoney: (usdAmount: number, opts?: { target?: CurrencyCode; compact?: boolean; minDecimals?: number }) => string;
  syncFromSettings: (settings: PlatformSettings) => void;
}

const DEFAULT_RATES: RatesMap = {
  USD: 1,
  IDR: DEFAULT_PLATFORM_SETTINGS.usdToIdrRate || 16000,
  EUR: DEFAULT_PLATFORM_SETTINGS.usdToEurRate || 0.92,
  GBP: DEFAULT_PLATFORM_SETTINGS.usdToGbpRate || 0.79,
  SGD: DEFAULT_PLATFORM_SETTINGS.usdToSgdRate || 1.34,
};

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const [hasExplicitPreference, setHasExplicitPreference] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(CURRENCY_STORAGE_KEY) as CurrencyCode | null;
      return Boolean(saved && SUPPORTED_CURRENCIES.some((c) => c.code === saved));
    } catch {
      return false;
    }
  });

  const [currency, setCurrencyState] = useState<CurrencyCode>(() => {
    try {
      const saved = localStorage.getItem(CURRENCY_STORAGE_KEY) as CurrencyCode | null;
      if (saved && SUPPORTED_CURRENCIES.some((c) => c.code === saved)) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'USD';
  });

  const [rates, setRates] = useState<RatesMap>(() => {
    try {
      const rawCache = localStorage.getItem(FX_CACHE_STORAGE_KEY);
      if (rawCache) {
        const parsed = JSON.parse(rawCache) as FxCacheRecord;
        if (parsed?.rates?.IDR > 0) {
          return { ...DEFAULT_RATES, ...parsed.rates, USD: 1 };
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_RATES;
  });

  const [ratesUpdatedAt, setRatesUpdatedAt] = useState<string | null>(() => {
    try {
      const rawCache = localStorage.getItem(FX_CACHE_STORAGE_KEY);
      if (rawCache) {
        const parsed = JSON.parse(rawCache) as FxCacheRecord;
        return parsed?.updatedAt || null;
      }
    } catch {
      // ignore
    }
    return null;
  });

  const [ratesSource, setRatesSource] = useState<'external_api' | 'cache' | 'platform'>('platform');

  const setCurrency = useCallback((code: CurrencyCode) => {
    setCurrencyState(code);
    setHasExplicitPreference(true);
    try {
      localStorage.setItem(CURRENCY_STORAGE_KEY, code);
    } catch {
      // ignore
    }
  }, []);

  const syncFromSettings = useCallback((settings: PlatformSettings) => {
    setRates((prev) => ({
      USD: 1,
      IDR: prev.IDR && ratesSource === 'external_api' ? prev.IDR : Number(settings.usdToIdrRate) > 0 ? Number(settings.usdToIdrRate) : prev.IDR || 16000,
      EUR: prev.EUR && ratesSource === 'external_api' ? prev.EUR : Number(settings.usdToEurRate) > 0 ? Number(settings.usdToEurRate) : prev.EUR || 0.92,
      GBP: prev.GBP && ratesSource === 'external_api' ? prev.GBP : Number(settings.usdToGbpRate) > 0 ? Number(settings.usdToGbpRate) : prev.GBP || 0.79,
      SGD: prev.SGD && ratesSource === 'external_api' ? prev.SGD : Number(settings.usdToSgdRate) > 0 ? Number(settings.usdToSgdRate) : prev.SGD || 1.34,
    }));
  }, [ratesSource]);

  const fetchLiveExternalRates = useCallback(async (forceRefresh = false) => {
    try {
      if (!forceRefresh) {
        const rawCache = localStorage.getItem(FX_CACHE_STORAGE_KEY);
        if (rawCache) {
          const cached = JSON.parse(rawCache) as FxCacheRecord;
          if (cached?.cachedAtMs && Date.now() - cached.cachedAtMs < FX_CACHE_TTL_MS && cached?.rates?.IDR > 0) {
            setRates({ ...DEFAULT_RATES, ...cached.rates, USD: 1 });
            setRatesUpdatedAt(cached.updatedAt);
            setRatesSource('cache');
            return;
          }
        }
      }

      const resp = await fetch(EXTERNAL_FX_API_URL, { signal: AbortSignal.timeout(6000) });
      if (!resp.ok) throw new Error('FX fetch failed');
      const data = await resp.json();
      const apiRates = data?.rates;
      if (apiRates && Number(apiRates.IDR) > 0) {
        const nextRates: RatesMap = {
          USD: 1,
          IDR: Math.round(Number(apiRates.IDR)),
          EUR: Number(Number(apiRates.EUR || DEFAULT_RATES.EUR).toFixed(4)),
          GBP: Number(Number(apiRates.GBP || DEFAULT_RATES.GBP).toFixed(4)),
          SGD: Number(Number(apiRates.SGD || DEFAULT_RATES.SGD).toFixed(4)),
        };
        const updatedIso = data.time_last_update_utc
          ? new Date(data.time_last_update_utc).toISOString()
          : new Date().toISOString();
        setRates(nextRates);
        setRatesUpdatedAt(updatedIso);
        setRatesSource('external_api');
        try {
          const cachePayload: FxCacheRecord = {
            rates: nextRates,
            updatedAt: updatedIso,
            cachedAtMs: Date.now(),
            source: 'external_api',
          };
          localStorage.setItem(FX_CACHE_STORAGE_KEY, JSON.stringify(cachePayload));
        } catch {
          // ignore cache write failure
        }
      }
    } catch {
      // Fallback smoothly to platform settings rates if external FX API is unreachable
      fetch('/api/public/stats')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.settings) {
            setRates({
              USD: 1,
              IDR: Number(data.settings.usdToIdrRate) > 0 ? Number(data.settings.usdToIdrRate) : DEFAULT_RATES.IDR,
              EUR: Number(data.settings.usdToEurRate) > 0 ? Number(data.settings.usdToEurRate) : DEFAULT_RATES.EUR,
              GBP: Number(data.settings.usdToGbpRate) > 0 ? Number(data.settings.usdToGbpRate) : DEFAULT_RATES.GBP,
              SGD: Number(data.settings.usdToSgdRate) > 0 ? Number(data.settings.usdToSgdRate) : DEFAULT_RATES.SGD,
            });
            setRatesSource('platform');
          }
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    void fetchLiveExternalRates(false);
  }, [fetchLiveExternalRates]);

  const refreshRates = useCallback(async () => {
    await fetchLiveExternalRates(true);
  }, [fetchLiveExternalRates]);

  const convertFromUsd = useCallback(
    (usdAmount: number, target?: CurrencyCode) => {
      const safe = Number.isFinite(usdAmount) ? usdAmount : 0;
      const code = target || currency;
      return safe * (rates[code] || 1);
    },
    [currency, rates]
  );

  const convertToUsd = useCallback(
    (amount: number, source?: CurrencyCode) => {
      const safe = Number.isFinite(amount) ? amount : 0;
      const code = source || currency;
      const rate = rates[code] || 1;
      return rate > 0 ? safe / rate : safe;
    },
    [currency, rates]
  );

  const formatMoney = useCallback(
    (usdAmount: number, opts?: { target?: CurrencyCode; compact?: boolean; minDecimals?: number }) => {
      const code = opts?.target || currency;
      const meta = SUPPORTED_CURRENCIES.find((c) => c.code === code) || SUPPORTED_CURRENCIES[0];
      const converted = convertFromUsd(usdAmount, code);
      const isTinyNonIdr = code !== 'IDR' && converted > 0 && converted < 0.01;
      const minDigits = opts?.minDecimals ?? (isTinyNonIdr ? 4 : meta.decimals);
      const maxDigits = code === 'IDR' ? 0 : isTinyNonIdr ? 4 : Math.max(meta.decimals, 2);

      return new Intl.NumberFormat(meta.locale, {
        style: 'currency',
        currency: code,
        minimumFractionDigits: minDigits,
        maximumFractionDigits: maxDigits,
        notation: opts?.compact ? 'compact' : 'standard',
      }).format(converted);
    },
    [currency, convertFromUsd]
  );

  return (
    <CurrencyContext.Provider
      value={{
        currency,
        setCurrency,
        hasExplicitPreference,
        rates,
        ratesUpdatedAt,
        ratesSource,
        refreshRates,
        convertFromUsd,
        convertToUsd,
        formatMoney,
        syncFromSettings,
      }}
    >
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency() {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    throw new Error('useCurrency must be used inside CurrencyProvider');
  }
  return ctx;
}
