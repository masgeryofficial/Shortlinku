import React, { useCallback, useEffect, useState } from 'react';
import {
  Webhook,
  Plus,
  Trash2,
  Send,
  Copy,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { auth } from '../../lib/firebase';

interface AdvertiserWebhookItem {
  id: string;
  userId: string;
  name: string;
  url: string;
  events: string[];
  secret: string;
  active: boolean;
  lastTriggeredAt?: string | null;
  lastStatusCode?: number | null;
  lastDeliveryOk?: boolean | null;
  createdAt: string;
  updatedAt: string;
}

interface AdvertiserWebhookLog {
  id: string;
  userId: string;
  webhookId: string;
  webhookUrl: string;
  event: string;
  statusCode: number;
  ok: boolean;
  latencyMs: number;
  createdAt: string;
}

interface AdvertiserWebhooksTabProps {
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const WEBHOOK_EVENT_OPTIONS: { id: string; label: string; desc: string }[] = [
  { id: 'conversion', label: 'Conversion Event', desc: 'Terkirim saat pixel mencatat konversi baru' },
  { id: 'ad_click', label: 'Valid Ad Click', desc: 'Terkirim saat pengunjung melakukan klik valid pada iklan' },
  { id: 'campaign_milestone', label: 'Campaign Milestone', desc: 'Terkirim saat budget atau impresi mencapai target' },
  { id: 'budget_80_pct', label: '80% Budget Alert', desc: 'Peringatan otomatis saat anggaran terpakai 80%' },
  { id: 'low_balance', label: 'Low Balance Alert', desc: 'Notifikasi saldo iklan di bawah ambang batas' },
];

export function AdvertiserWebhooksTab({ onNotify }: AdvertiserWebhooksTabProps) {
  const [hooks, setHooks] = useState<AdvertiserWebhookItem[]>([]);
  const [logs, setLogs] = useState<AdvertiserWebhookLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [selectedEvents, setSelectedEvents] = useState<string[]>(['conversion', 'ad_click', 'campaign_milestone']);

  const loadWebhooks = useCallback(async () => {
    setLoading(true);
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      if (!idToken) return;
      const resp = await fetch('/api/advertiser/webhooks', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data) {
        setHooks(Array.isArray(data.hooks) ? data.hooks : []);
        setLogs(Array.isArray(data.logs) ? data.logs : []);
      }
    } catch {
      // keep existing state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWebhooks();
  }, [loadWebhooks]);

  const toggleEvent = (evtId: string) => {
    setSelectedEvents((prev) =>
      prev.includes(evtId) ? (prev.length > 1 ? prev.filter((x) => x !== evtId) : prev) : [...prev, evtId]
    );
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = url.trim();
    if (!cleanUrl) return;
    setSaving(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('Sesi tidak valid. Silakan login kembali.');
      const resp = await fetch('/api/advertiser/webhooks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          name: name.trim() || 'Endpoint Webhook Advertiser',
          url: cleanUrl,
          events: selectedEvents,
          active: true,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(data?.error || 'Gagal menyimpan webhook endpoint.');
      setName('');
      setUrl('');
      await loadWebhooks();
      onNotify('success', 'Webhook real-time berhasil ditambahkan & siap menerima event POST.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan webhook endpoint.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (hook: AdvertiserWebhookItem) => {
    setTogglingId(hook.id);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) return;
      const resp = await fetch('/api/advertiser/webhooks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          id: hook.id,
          name: hook.name,
          url: hook.url,
          events: hook.events,
          active: !hook.active,
        }),
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => null);
        throw new Error(d?.error || 'Gagal memperbarui status webhook.');
      }
      await loadWebhooks();
      onNotify('info', `Webhook "${hook.name}" ${!hook.active ? 'diaktifkan' : 'dijeda'}.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengubah status webhook.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleTestFire = async (hook: AdvertiserWebhookItem) => {
    setTestingId(hook.id);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) return;
      const resp = await fetch('/api/advertiser/webhooks/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ webhookId: hook.id }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(data?.error || 'Gagal menguji webhook.');
      await loadWebhooks();
      const log = data?.latestLog as AdvertiserWebhookLog | null;
      if (log?.ok) {
        onNotify('success', `Test POST berhasil! Endpoint merespons HTTP ${log.statusCode} (${log.latencyMs}ms).`);
      } else {
        onNotify(
          'info',
          `Permintaan POST dikirim (HTTP ${log?.statusCode || 0}). Periksa log pengiriman di bawah.`
        );
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menjalankan test webhook.');
    } finally {
      setTestingId(null);
    }
  };

  const handleDelete = async (hook: AdvertiserWebhookItem) => {
    setDeletingId(hook.id);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) return;
      const resp = await fetch(`/api/advertiser/webhooks/${encodeURIComponent(hook.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) throw new Error('Gagal menghapus webhook.');
      await loadWebhooks();
      onNotify('info', `Webhook "${hook.name}" dihapus.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menghapus webhook.');
    } finally {
      setDeletingId(null);
    }
  };

  const copySecret = (val: string) => {
    navigator.clipboard?.writeText(val);
    onNotify('success', 'Signing secret HMAC-SHA256 disalin.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Webhook className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span>Real-Time Advertiser Webhooks</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Terima notifikasi HTTP POST secara real-time saat terjadi konversi, klik valid, atau milestone kampanye.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadWebhooks()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Muat Ulang</span>
        </button>
      </div>

      {/* Create New Webhook Form */}
      <form
        onSubmit={handleCreateWebhook}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4"
      >
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
          Tambah Endpoint Webhook Baru
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Nama Webhook
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: CRM Conversion Receiver"
              className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs sm:text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Endpoint Callback URL (HTTPS/HTTP) *
            </label>
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://api.bisnisanda.com/webhooks/shortlinku"
              className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 rounded-lg text-xs sm:text-sm font-mono"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Event yang Dilanggan (Subscribe)
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {WEBHOOK_EVENT_OPTIONS.map((opt) => {
              const checked = selectedEvents.includes(opt.id);
              return (
                <label
                  key={opt.id}
                  className={`p-3 rounded-lg border text-xs cursor-pointer transition-colors flex items-start gap-2 ${
                    checked
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleEvent(opt.id)}
                    className="mt-0.5"
                  />
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{opt.label}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{opt.desc}</p>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{saving ? 'Menyimpan...' : 'Simpan Webhook Endpoint'}</span>
        </button>
      </form>

      {/* Configured Endpoints */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Endpoint Terdaftar ({hooks.length})
          </h2>
          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="w-3.5 h-3.5" /> HMAC-SHA256 Signed
          </span>
        </div>

        {loading && hooks.length === 0 ? (
          <div className="p-6 space-y-3 animate-pulse">
            <div className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800" />
            <div className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800" />
          </div>
        ) : hooks.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada webhook endpoint terdaftar. Tambahkan callback URL di atas untuk menerima POST real-time.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {hooks.map((hook) => (
              <div key={hook.id} className="p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">{hook.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          hook.active
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                        }`}
                      >
                        {hook.active ? 'ACTIVE' : 'PAUSED'}
                      </span>
                      {hook.lastTriggeredAt && (
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          Terakhir: HTTP {hook.lastStatusCode ?? 0} ({hook.lastDeliveryOk ? 'OK' : 'ERR'})
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-blue-700 dark:text-blue-400 break-all">{hook.url}</p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(hook.events || []).map((ev) => (
                        <span
                          key={ev}
                          className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-700 dark:text-slate-300"
                        >
                          {ev}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={testingId === hook.id}
                      onClick={() => void handleTestFire(hook)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      <Send className="w-3 h-3" />
                      <span>{testingId === hook.id ? 'Mengirim...' : 'Test POST'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={togglingId === hook.id}
                      onClick={() => void handleToggleActive(hook)}
                      className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {hook.active ? 'Jeda' : 'Aktifkan'}
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === hook.id}
                      onClick={() => void handleDelete(hook)}
                      className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg cursor-pointer"
                      aria-label={`Hapus webhook ${hook.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-[11px] font-mono">
                  <span className="text-slate-600 dark:text-slate-300 truncate">
                    Secret Header (<code>X-Shortlinku-Signature</code>): <strong>{hook.secret}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => copySecret(hook.secret)}
                    className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 font-semibold hover:underline cursor-pointer shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Salin Secret</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Delivery Logs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Log Pengiriman Webhook Terbaru ({logs.length})
          </h3>
        </div>
        {logs.length === 0 ? (
          <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
            Belum ada riwayat pengiriman webhook. Klik "Test POST" untuk menguji endpoint Anda.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <th className="py-2.5 px-4">Waktu</th>
                  <th className="py-2.5 px-4">Event</th>
                  <th className="py-2.5 px-4">Target URL</th>
                  <th className="py-2.5 px-4 text-right">Status</th>
                  <th className="py-2.5 px-4 text-right">Latensi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {new Date(l.createdAt).toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {l.event}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-400 max-w-[260px] truncate">
                      {l.webhookUrl}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          l.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {l.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                        {l.statusCode || 'ERR'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                      {l.latencyMs}ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
