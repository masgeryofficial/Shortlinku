import React from 'react';

export function PublisherDashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Memuat dashboard publisher">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-6 w-56 rounded-lg bg-slate-200 dark:bg-slate-800" />
          <div className="h-4 w-80 max-w-full rounded bg-slate-100 dark:bg-slate-800/70" />
        </div>
        <div className="h-9 w-40 rounded-lg bg-slate-200 dark:bg-slate-800" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-28 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-slate-800" />
            </div>
            <div className="h-7 w-32 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-3 w-24 rounded bg-slate-100 dark:bg-slate-800/70" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="h-4 w-48 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-4 w-24 rounded bg-slate-100 dark:bg-slate-800" />
          </div>
          <div className="h-60 w-full rounded-lg bg-slate-100 dark:bg-slate-800/60" />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="h-4 w-40 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-10 w-full rounded-lg bg-slate-100 dark:bg-slate-800/70" />
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="h-4 w-44 rounded bg-slate-200 dark:bg-slate-800" />
        {[1, 2, 3, 4, 5].map((r) => (
          <div key={r} className="h-11 w-full rounded-lg bg-slate-100 dark:bg-slate-800/60" />
        ))}
      </div>
    </div>
  );
}

export function AdvertiserDashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Memuat dashboard advertiser">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-24 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-7 w-7 rounded-lg bg-slate-100 dark:bg-slate-800" />
            </div>
            <div className="h-7 w-28 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-3 w-36 rounded bg-slate-100 dark:bg-slate-800/70" />
          </div>
        ))}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="h-5 w-44 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="flex gap-2">
            <div className="h-8 w-24 rounded-lg bg-slate-100 dark:bg-slate-800" />
            <div className="h-8 w-32 rounded-lg bg-slate-200 dark:bg-slate-800" />
          </div>
        </div>
        <div className="space-y-3">
          {[1, 2, 3, 4].map((item) => (
            <div
              key={item}
              className="flex items-center justify-between gap-4 p-4 rounded-xl border border-slate-100 dark:border-slate-800"
            >
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <div className="w-16 h-12 rounded-lg bg-slate-200 dark:bg-slate-800 shrink-0" />
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-48 max-w-full rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-3 w-64 max-w-full rounded bg-slate-100 dark:bg-slate-800/70" />
                </div>
              </div>
              <div className="hidden sm:flex gap-2">
                <div className="h-8 w-20 rounded-lg bg-slate-100 dark:bg-slate-800" />
                <div className="h-8 w-20 rounded-lg bg-slate-100 dark:bg-slate-800" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
