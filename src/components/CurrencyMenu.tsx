import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Coins } from 'lucide-react';
import { SUPPORTED_CURRENCIES, useCurrency } from '../context/CurrencyContext';

interface CurrencyMenuProps {
  variant?: 'header' | 'sidebar' | 'compact';
  inverted?: boolean;
}

export function CurrencyMenu({ variant = 'header', inverted = false }: CurrencyMenuProps) {
  const { currency, setCurrency } = useCurrency();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const current = SUPPORTED_CURRENCIES.find((c) => c.code === currency) || SUPPORTED_CURRENCIES[0];

  const triggerClass =
    variant === 'sidebar'
      ? 'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer'
      : inverted
      ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900/70 text-xs font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer'
      : 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer';

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={triggerClass}
        title="Pilih Mata Uang"
      >
        <span className="inline-flex items-center gap-1.5">
          <Coins className="w-3.5 h-3.5 opacity-80" />
          <span className="notranslate font-mono">{current.code}</span>
        </span>
        <ChevronDown className="w-3.5 h-3.5 opacity-70" />
      </button>

      {open && (
        <div className="absolute right-0 mt-1.5 w-48 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1 z-50">
          {SUPPORTED_CURRENCIES.map((c) => (
            <button
              key={c.code}
              type="button"
              onClick={() => {
                setCurrency(c.code);
                setOpen(false);
              }}
              className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer ${
                c.code === currency
                  ? 'font-semibold text-blue-700 dark:text-blue-400 bg-blue-50/60 dark:bg-blue-950/40'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              <span>{c.label}</span>
              <span className="notranslate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {c.code} ({c.symbol})
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
