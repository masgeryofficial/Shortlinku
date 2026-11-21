import React, { useMemo, useState } from 'react';
import { Globe2, Plus, Search, X } from 'lucide-react';
import { ALL_COUNTRIES } from '../../lib/countries';
import { GeoTargetingMode } from '../../types';

interface GeoTargetingSelectorProps {
  mode: GeoTargetingMode;
  selectedCountries: string[];
  onModeChange: (mode: GeoTargetingMode) => void;
  onCountriesChange: (countries: string[]) => void;
}

const REGION_PRESETS: { label: string; countries: string[] }[] = [
  {
    label: 'Indonesia',
    countries: ['Indonesia'],
  },
  {
    label: 'Asia Tenggara',
    countries: [
      'Indonesia',
      'Malaysia',
      'Singapore',
      'Thailand',
      'Philippines',
      'Vietnam',
      'Brunei Darussalam',
    ],
  },
  {
    label: 'Tier-1 Global',
    countries: ['United States', 'United Kingdom', 'Canada', 'Australia', 'Germany'],
  },
];

export function GeoTargetingSelector({
  mode,
  selectedCountries,
  onModeChange,
  onCountriesChange,
}: GeoTargetingSelectorProps) {
  const [countrySearch, setCountrySearch] = useState('');

  const selectedSet = useMemo(() => new Set(selectedCountries), [selectedCountries]);

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return ALL_COUNTRIES;
    return ALL_COUNTRIES.filter((country) => country.toLowerCase().includes(q));
  }, [countrySearch]);

  const toggleCountry = (country: string) => {
    if (selectedSet.has(country)) {
      onCountriesChange(selectedCountries.filter((item) => item !== country));
    } else {
      if (selectedCountries.length >= 250) return;
      onCountriesChange([...selectedCountries, country]);
    }
  };

  const applyPreset = (presetCountries: string[]) => {
    const merged = new Set(selectedCountries);
    for (const c of presetCountries) {
      if (merged.size < 250) merged.add(c);
    }
    onCountriesChange(Array.from(merged));
  };

  return (
    <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3.5 bg-slate-50/50 dark:bg-slate-800/30">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe2 className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
          <div>
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">
              Aturan Geo-Targeting Traffic Iklan
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Tentukan negara yang diizinkan (Include) atau dikecualikan (Exclude) saat iklan ditayangkan.
            </p>
          </div>
        </div>
        {mode !== 'all' && (
          <span className="text-[11px] font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400">
            {selectedCountries.length} negara dipilih
          </span>
        )}
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => onModeChange('all')}
          className={`px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
            mode === 'all'
              ? 'border-blue-700 bg-blue-50/80 dark:bg-blue-950/50 ring-1 ring-blue-700'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600'
          }`}
        >
          <p className="text-xs font-bold text-slate-900 dark:text-white">Semua Negara</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Tayangkan ke traffic global tanpa batas wilayah.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onModeChange('include')}
          className={`px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
            mode === 'include'
              ? 'border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 ring-1 ring-emerald-700'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600'
          }`}
        >
          <p className="text-xs font-bold text-slate-900 dark:text-white">Include Negara Tertentu</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Hanya tampilkan iklan ke negara yang Anda pilih.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onModeChange('exclude')}
          className={`px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
            mode === 'exclude'
              ? 'border-amber-700 bg-amber-50/70 dark:bg-amber-950/40 ring-1 ring-amber-700'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600'
          }`}
        >
          <p className="text-xs font-bold text-slate-900 dark:text-white">Exclude Negara Tertentu</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Blokir penayangan iklan pada negara yang dikecualikan.
          </p>
        </button>
      </div>

      {mode !== 'all' && (
        <div className="space-y-3 pt-1">
          {/* Quick Presets + Search */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={countrySearch}
                onChange={(e) => setCountrySearch(e.target.value)}
                placeholder="Cari nama negara (mis. Indonesia, Singapore, United States)..."
                className="w-full pl-8 pr-3 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 dark:text-slate-100 rounded-lg text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {REGION_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyPreset(preset.countries)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-500 rounded-md text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3 h-3 text-blue-700 dark:text-blue-400" />
                  <span>{preset.label}</span>
                </button>
              ))}
              {selectedCountries.length > 0 && (
                <button
                  type="button"
                  onClick={() => onCountriesChange([])}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-red-700 dark:text-red-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Kosongkan
                </button>
              )}
            </div>
          </div>

          {/* Selected Countries Removable Action Buttons */}
          {selectedCountries.length > 0 && (
            <div className="flex flex-wrap gap-1.5 p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg max-h-28 overflow-y-auto">
              {selectedCountries.map((country) => (
                <button
                  key={country}
                  type="button"
                  onClick={() => toggleCountry(country)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                    mode === 'include'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                  }`}
                >
                  <span>{country}</span>
                  <X className="w-3 h-3" />
                </button>
              ))}
            </div>
          )}

          {/* Country Multi-Select Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 max-h-44 overflow-y-auto p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
            {filteredCountries.length === 0 ? (
              <p className="col-span-full py-3 text-center text-xs text-slate-500 dark:text-slate-400">
                Negara tidak ditemukan untuk kata kunci &ldquo;{countrySearch}&rdquo;.
              </p>
            ) : (
              filteredCountries.map((country) => {
                const checked = selectedSet.has(country);
                return (
                  <label
                    key={country}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200 font-semibold'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCountry(country)}
                      className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <span className="truncate">{country}</span>
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
