import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Code2, Copy, Crosshair, PlayCircle, RefreshCw, TrendingUp } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { AdCampaign, AdvertiserConversionTrackingSummary } from '../../types';

interface AdConversionTrackingTabProps {
  campaigns: AdCampaign[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const EVENT_PRESETS = ['Purchase', 'Lead', 'SignUp', 'AddToCart', 'CompleteRegistration'];

export function AdConversionTrackingTab({ campaigns, onNotify }: AdConversionTrackingTabProps) {
  const [summary, setSummary] = useState<AdvertiserConversionTrackingSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('all');
  const [eventName, setEventName] = useState<string>('Purchase');
  const [sampleValueUsd, setSampleValueUsd] = useState<string>('15.00');
  const [snippetFormat, setSnippetFormat] = useState<'script' | 'img'>('script');
  const [testingPixel, setTestingPixel] = useState(false);
  const [savingEvent, setSavingEvent] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) return;
      const resp = await fetch('/api/advertiser/conversion-tracking', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.ok) {
        setSummary({
          pixelId: data.pixelId,
          defaultEventName: data.defaultEventName || 'Purchase',
          totalConversions: Number(data.totalConversions || 0),
          totalValueUsd: Number(data.totalValueUsd || 0),
          campaigns: Array.isArray(data.campaigns) ? data.campaigns : [],
          recentEvents: Array.isArray(data.recentEvents) ? data.recentEvents : [],
        });
        if (data.defaultEventName) {
          setEventName(data.defaultEventName);
        }
      }
    } catch {
      // keep previous summary state if offline
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, campaigns.length]);

  const baseOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://shortlinku.site';
  const pixelId = summary?.pixelId || 'px_loading';
  const cleanEvent = eventName.trim() || 'Purchase';
  const numericValue = Math.max(0, Number(sampleValueUsd) || 0);
  const campaignParam = selectedCampaignId !== 'all' ? selectedCampaignId : '';

  const scriptSnippet = useMemo(() => {
    const cidLine = campaignParam ? `    campaignId: '${campaignParam}',\n` : '';
    return `<!-- Shortlinku Ad Conversion Tracking Pixel -->
<script>
(function() {
  var payload = {
    pixelId: '${pixelId}',
${cidLine}    eventName: '${cleanEvent}',
    conversionValueUsd: ${numericValue.toFixed(2)},
    pageUrl: window.location.href
  };
  var endpoint = '${baseOrigin}/api/ads/conversion';
  if (navigator.sendBeacon) {
    navigator.sendBeacon(endpoint, new Blob([JSON.stringify(payload)], { type: 'application/json' }));
  } else {
    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true
    });
  }
})();
</script>`;
  }, [baseOrigin, pixelId, campaignParam, cleanEvent, numericValue]);

  const imgPixelSnippet = useMemo(() => {
    const qs = new URLSearchParams({
      pid: pixelId,
      ...(campaignParam ? { cid: campaignParam } : {}),
      ev: cleanEvent,
      val: numericValue.toFixed(2),
    });
    return `<!-- Shortlinku 1x1 Conversion Tracking Pixel (No-JS / HTML Fallback) -->
<img src="${baseOrigin}/api/ads/pixel.gif?${qs.toString()}" width="1" height="1" alt="" style="display:none;border:0;" />`;
  }, [baseOrigin, pixelId, campaignParam, cleanEvent, numericValue]);

  const handleCopySnippet = () => {
    const text = snippetFormat === 'script' ? scriptSnippet : imgPixelSnippet;
    navigator.clipboard?.writeText(text);
    onNotify('success', 'Kode tracking pixel berhasil disalin ke clipboard.');
  };

  const handleSaveDefaultEvent = async () => {
    if (!cleanEvent) return;
    setSavingEvent(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) return;
      const resp = await fetch('/api/advertiser/conversion-tracking', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ defaultEventName: cleanEvent }),
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.ok) {
        setSummary(data);
        onNotify('success', `Event konversi default disimpan (${cleanEvent}).`);
      } else {
        onNotify('error', data?.error || 'Gagal menyimpan pengaturan event.');
      }
    } catch {
      onNotify('error', 'Terjadi kesalahan saat menyimpan event konversi.');
    } finally {
      setSavingEvent(false);
    }
  };

  const handleTestPixel = async () => {
    setTestingPixel(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) return;
      const resp = await fetch('/api/advertiser/conversion-tracking/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          campaignId: campaignParam || undefined,
          eventName: cleanEvent,
          conversionValueUsd: numericValue,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.ok) {
        setSummary(data);
        onNotify('success', `Test event "${cleanEvent}" ($${numericValue.toFixed(2)}) berhasil tercatat oleh tracking pixel.`);
      } else {
        onNotify('error', data?.error || 'Gagal menguji tracking pixel.');
      }
    } catch {
      onNotify('error', 'Gagal terhubung ke server untuk menguji pixel.');
    } finally {
      setTestingPixel(false);
    }
  };

  const totalClicks = useMemo(
    () => (summary?.campaigns || []).reduce((s, c) => s + Number(c.validClicks || 0), 0),
    [summary]
  );
  const overallConversionRate =
    totalClicks > 0 && summary
      ? ((summary.totalConversions / totalClicks) * 100).toFixed(2)
      : summary && summary.totalConversions > 0
      ? '100.00'
      : '0.00';

  return (
    <div className="space-y-6">
      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Unique Pixel ID</p>
          <p className="text-sm font-bold font-mono text-slate-900 dark:text-white mt-1.5 truncate">
            {pixelId}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Konversi Tercatat</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {(summary?.totalConversions || 0).toLocaleString('id-ID')}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Post-Click Conversion Rate</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {overallConversionRate}%
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Nilai Konversi Terukur</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            ${(summary?.totalValueUsd || 0).toFixed(2)}
          </p>
        </div>
      </div>

      {/* Pixel Snippet Generator */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Crosshair className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Generator Snippet Pixel Konversi
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pasang cuplikan kode berikut pada halaman terima kasih / konfirmasi landing page Anda untuk melacak konversi pasca-klik.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadSummary()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Target Kampanye
            </label>
            <select
              value={selectedCampaignId}
              onChange={(e) => setSelectedCampaignId(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs"
            >
              <option value="all">Semua Kampanye (Account Pixel)</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Nama Event Konversi
            </label>
            <div className="flex gap-1.5">
              <select
                value={EVENT_PRESETS.includes(eventName) ? eventName : 'custom'}
                onChange={(e) => {
                  if (e.target.value !== 'custom') setEventName(e.target.value);
                }}
                className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs"
              >
                {EVENT_PRESETS.map((ev) => (
                  <option key={ev} value={ev}>
                    {ev}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={savingEvent}
                onClick={() => void handleSaveDefaultEvent()}
                className="px-3 py-2 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
              >
                {savingEvent ? '...' : 'Simpan'}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Nilai Konversi Default (USD)
            </label>
            <input
              type="number"
              min="0"
              step="0.5"
              value={sampleValueUsd}
              onChange={(e) => setSampleValueUsd(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs font-mono tabular-nums"
            />
          </div>
        </div>

        {/* Format Selector + Code Output */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setSnippetFormat('script')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                  snippetFormat === 'script'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>JavaScript Snippet</span>
              </button>
              <button
                type="button"
                onClick={() => setSnippetFormat('img')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                  snippetFormat === 'img'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <span>1x1 HTML Image Pixel</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={testingPixel}
                onClick={() => void handleTestPixel()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <PlayCircle className="w-3.5 h-3.5" />
                <span>{testingPixel ? 'Mengirim Ping...' : 'Test Pixel Event'}</span>
              </button>
              <button
                type="button"
                onClick={handleCopySnippet}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Salin Snippet</span>
              </button>
            </div>
          </div>

          <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto border border-slate-800 leading-relaxed">
            {snippetFormat === 'script' ? scriptSnippet : imgPixelSnippet}
          </pre>
        </div>
      </div>

      {/* Per-Campaign Post-Click Conversion Rates + Recent Events */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Rasio Konversi Pasca-Klik per Kampanye
            </h3>
          </div>
          {!summary || summary.campaigns.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Belum ada kampanye untuk dilacak konversinya. Buat kampanye terlebih dahulu.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                    <th className="py-3 px-4">Kampanye</th>
                    <th className="py-3 px-4 text-right">Klik Valid</th>
                    <th className="py-3 px-4 text-right">Konversi</th>
                    <th className="py-3 px-4 text-right">Conv. Rate</th>
                    <th className="py-3 px-4 text-right">Nilai (USD)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {summary.campaigns.map((row) => (
                    <tr key={row.campaignId} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                        {row.campaignName}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {row.validClicks.toLocaleString('id-ID')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                        {row.conversions.toLocaleString('id-ID')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                        {row.conversionRatePct.toFixed(2)}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        ${row.conversionValueUsd.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Log Event Pixel Terbaru ({summary?.recentEvents.length || 0})
            </h3>
          </div>
          {!summary || summary.recentEvents.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Belum ada event pixel tercatat. Gunakan tombol &ldquo;Test Pixel Event&rdquo; di atas atau pasang snippet di landing page Anda.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
              {summary.recentEvents.map((ev) => (
                <div key={ev.id} className="px-4 py-3 text-xs space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {ev.eventName} · {ev.source === 'test' ? 'Test Ping' : ev.source === 'img_pixel' ? '1x1 Pixel' : 'JS Snippet'}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      +${Number(ev.conversionValueUsd || 0).toFixed(2)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {ev.campaignName ? `Kampanye: ${ev.campaignName}` : 'Account-level pixel'} ·{' '}
                    {new Date(ev.createdAt).toLocaleString('id-ID')}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
