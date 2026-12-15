import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Webhook,
  XCircle,
} from 'lucide-react';
import { PaymentWebhookLog } from '../../../types';
import { Cat04Props, isMaskedOrPlaceholderSecret } from './settingsTypes';

interface Props extends Cat04Props {
  activeSubTab: string;
}

export function Cat04PaymentGatewaySection({
  activeSubTab,
  formSettings,
  setFormSettings,
  persistSettings,
  getAdminAuthHeaders,
  onRefresh,
  onNotify,
  isSuperAdmin,
  paymentGateways,
  setPaymentGateways,
  savingGateways,
  setSavingGateways,
  showGatewaySecrets,
  setShowGatewaySecrets,
  gatewaysLoaded,
  gatewaysLoadError,
  reloadGatewaysConfig,
}: Props) {
  const [testingProvider, setTestingProvider] = useState<'midtrans' | 'xendit' | 'paypal' | null>(null);
  const [probeResults, setProbeResults] = useState<
    Record<string, { ok: boolean; status: string; detail: string }>
  >({});
  const [webhookLogs, setWebhookLogs] = useState<PaymentWebhookLog[]>([]);
  const [webhookLoading, setWebhookLoading] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [encryptionConfigured, setEncryptionConfigured] = useState<boolean | null>(null);
  const [superAdminEmail, setSuperAdminEmail] = useState<string>('nadiafebriana310@gmail.com');

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const checkEncryptionStatus = async () => {
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/integrations-config', { headers, cache: 'no-store' });
      if (resp.ok) {
        const data = await resp.json().catch(() => null);
        if (typeof data?.encryptionKeyConfigured === 'boolean') {
          setEncryptionConfigured(data.encryptionKeyConfigured);
        }
        if (data?.superAdminEmail) {
          setSuperAdminEmail(String(data.superAdminEmail));
        }
      }
    } catch {
      // ignore
    }
  };

  const loadWebhookLogs = async () => {
    setWebhookLoading(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/payments/webhook-logs', { headers });
      if (resp.ok) {
        const data = await resp.json();
        setWebhookLogs(Array.isArray(data?.items) ? data.items : []);
      }
    } catch {
      // ignore
    } finally {
      setWebhookLoading(false);
    }
  };

  useEffect(() => {
    if (activeSubTab === 'webhooks') {
      void loadWebhookLogs();
    }
    if (activeSubTab === 'gateways') {
      void checkEncryptionStatus();
    }
  }, [activeSubTab, gatewaysLoaded]);

  const handleTestGateway = async (provider: 'midtrans' | 'xendit' | 'paypal') => {
    if (!isSuperAdmin) {
      onNotify('error', 'Hanya Super Admin yang dapat menguji koneksi Payment Gateway.');
      return;
    }
    setTestingProvider(provider);
    try {
      const headers = await getAdminAuthHeaders();
      const bodyPayload: any = { provider };
      if (provider === 'midtrans') {
        bodyPayload.serverKey = paymentGateways.midtrans.serverKey;
        bodyPayload.environment = paymentGateways.midtrans.environment;
      } else if (provider === 'xendit') {
        bodyPayload.secretKey = paymentGateways.xendit.secretKey;
        bodyPayload.environment = paymentGateways.xendit.environment;
      } else if (provider === 'paypal') {
        bodyPayload.clientId = paymentGateways.paypal.clientId;
        bodyPayload.clientSecret = paymentGateways.paypal.clientSecret;
        bodyPayload.environment = paymentGateways.paypal.environment;
      }
      const resp = await fetch('/api/admin/payments/test-gateway', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(data?.error || 'Gagal menguji koneksi gateway.');
      setProbeResults((prev) => ({
        ...prev,
        [provider]: { ok: Boolean(data?.ok), status: String(data?.status || ''), detail: String(data?.detail || '') },
      }));
      onNotify(data?.ok ? 'success' : 'error', data?.detail || 'Pengujian selesai.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menguji koneksi gateway.');
    } finally {
      setTestingProvider(null);
    }
  };

  const handleSaveGateways = async () => {
    if (!isSuperAdmin) {
      onNotify('error', 'Hanya Super Admin yang dapat memperbarui kredensial rahasia Payment Gateway.');
      return;
    }
    if (!gatewaysLoaded) {
      onNotify('error', 'Konfigurasi dari database belum selesai dimuat. Muat ulang terlebih dahulu.');
      return;
    }
    setSavingGateways(true);
    try {
      const baseHeaders = await getAdminAuthHeaders();
      const headers = { ...baseHeaders, 'X-Requested-With': 'XMLHttpRequest', 'Cache-Control': 'no-store' };
      const resp = await fetch('/api/admin/integrations-config', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ paymentGateways }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        throw new Error(data?.error || 'Gagal menyimpan API Key Payment Gateway.');
      }
      const savedGateways = data?.paymentGateways || paymentGateways;
      setPaymentGateways(savedGateways);
      const nextSettings = {
        ...formSettings,
        midtransEnabled: Boolean(savedGateways.midtrans?.enabled),
        xenditEnabled: Boolean(savedGateways.xendit?.enabled),
        paypalEnabled: Boolean(savedGateways.paypal?.enabled),
      };
      setFormSettings(nextSettings);
      await persistSettings(
        nextSettings,
        'PAYMENT_GATEWAY_SETTINGS_UPDATED',
        `midtrans=${nextSettings.midtransEnabled} xendit=${nextSettings.xenditEnabled} paypal=${nextSettings.paypalEnabled}`
      );
      await Promise.all([reloadGatewaysConfig(), onRefresh()]);
      onNotify('success', 'Konfigurasi Midtrans, Xendit & PayPal berhasil disimpan ke Neon PostgreSQL.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan Payment Gateway.');
    } finally {
      setSavingGateways(false);
    }
  };

  const handleRetryWebhook = async (id: string) => {
    if (!isSuperAdmin) {
      onNotify('error', 'Hanya Super Admin yang dapat melakukan retry webhook.');
      return;
    }
    setRetryingId(id);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch(`/api/admin/payments/webhook-logs/${encodeURIComponent(id)}/retry`, {
        method: 'POST',
        headers,
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(data?.error || 'Retry webhook ditolak.');
      await loadWebhookLogs();
      onNotify(
        'success',
        data?.idempotent
          ? 'Transaksi sudah lunas sebelumnya (Idempotent aman, tidak ada pengkreditan ganda).'
          : 'Webhook diproses ulang dan saldo Advertiser dikreditkan.'
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memproses ulang webhook.');
    } finally {
      setRetryingId(null);
    }
  };

  const renderStatusPill = (
    enabled: boolean,
    secretVal?: string,
    isPlaceholderFlag?: boolean,
    hasKey?: boolean,
    credentialSource?: 'env' | 'db' | 'none'
  ) => {
    if (!enabled) {
      return (
        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
          Nonaktif
        </span>
      );
    }
    const configured = Boolean(hasKey) && !Boolean(isPlaceholderFlag);
    const maskedOrSet = configured || (!isPlaceholderFlag && !isMaskedOrPlaceholderSecret(secretVal, isPlaceholderFlag));
    const sourceLabel = credentialSource === 'env' ? 'Env Server' : 'DB Fallback';
    return (
      <span
        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border ${
          maskedOrSet
            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
            : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
        }`}
      >
        {maskedOrSet ? `Terkonfigurasi · ${sourceLabel}` : 'Belum Dikonfigurasi'}
      </span>
    );
  };

  if (activeSubTab === 'webhooks') {
    const endpoints = [
      { label: 'Midtrans Notification URL', url: `${origin}/api/webhooks/midtrans` },
      { label: 'Xendit Invoice Callback URL', url: `${origin}/api/webhooks/xendit` },
      { label: 'PayPal Webhook URL', url: `${origin}/api/webhooks/paypal` },
    ];

    return (
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <Webhook className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Endpoint Webhook Payment Gateway</h3>
          </div>
          <div className="space-y-2.5">
            {endpoints.map((ep) => (
              <div key={ep.label} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40">
                <div>
                  <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200">{ep.label}</p>
                  <p className="text-xs font-mono text-blue-700 dark:text-blue-400 break-all">{ep.url}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(ep.url).catch(() => {});
                    onNotify('info', `URL disalin: ${ep.url}`);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-[11px] font-semibold cursor-pointer self-start"
                >
                  <Copy className="w-3 h-3" />
                  <span>Salin</span>
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Webhook Logs &amp; Retry Idempotent</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Memantau verifikasi signature dan status pemrosesan callback Midtrans, Xendit &amp; PayPal.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadWebhookLogs()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${webhookLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
          <div className="max-h-96 overflow-x-auto overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <th className="py-2.5 px-4">Waktu</th>
                  <th className="py-2.5 px-4">Provider &amp; Order</th>
                  <th className="py-2.5 px-4">Signature</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {webhookLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      {webhookLoading ? 'Memuat log webhook...' : 'Belum ada callback webhook pembayaran diterima.'}
                    </td>
                  </tr>
                ) : (
                  webhookLogs.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-mono text-[11px] whitespace-nowrap text-slate-500">
                        {new Date(w.createdAt).toLocaleString('id-ID')}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px]">
                        <span className="font-bold uppercase">{w.provider}</span> · {w.orderId || '-'}
                        <div className="text-slate-500">{w.eventType}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        {w.signatureValid ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Valid
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-red-600 font-semibold">
                            <XCircle className="w-3.5 h-3.5" /> Invalid
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px]">
                        <div>{w.processStatus}</div>
                        {w.errorMessage && <div className="text-red-500">{w.errorMessage}</div>}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {w.signatureValid && isSuperAdmin && (
                          <button
                            type="button"
                            disabled={retryingId === w.id}
                            onClick={() => void handleRetryWebhook(w.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{retryingId === w.id ? 'Memproses...' : 'Retry'}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // activeSubTab === 'credentials'
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <KeyRound className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Kredensial Payment Gateway (Midtrans, Xendit &amp; PayPal)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Prioritas kredensial: Environment Variables Server terlebih dahulu, dengan fallback Neon PostgreSQL. Secret API Key selalu dimasking di browser.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void reloadGatewaysConfig()}
            className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Muat Ulang DB</span>
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              disabled={savingGateways || !gatewaysLoaded}
              onClick={() => void handleSaveGateways()}
              className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-lg text-[11px] font-semibold cursor-pointer shadow-sm"
            >
              <Save className="w-3 h-3" />
              <span>{savingGateways ? 'Menyimpan...' : 'Simpan Kredensial'}</span>
            </button>
          )}
          {!isSuperAdmin && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[11px] font-bold border border-amber-200 dark:border-amber-800 shrink-0">
              <Lock className="w-3.5 h-3.5" />
              <span>Read-Only (Edit khusus Super Admin)</span>
            </span>
          )}
        </div>
      </div>

      {gatewaysLoadError && (
        <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-2">
          <span>{gatewaysLoadError}</span>
          <button
            type="button"
            onClick={() => void reloadGatewaysConfig()}
            className="px-2.5 py-1 rounded border border-rose-300 dark:border-rose-700 text-[11px] font-semibold cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {!gatewaysLoaded && !gatewaysLoadError && (
        <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-600 dark:text-slate-300">
          Memuat konfigurasi Payment Gateway dari database aktif...
        </div>
      )}

      {/* Super Admin Authorization & Encryption Key Alerts */}
      {!isSuperAdmin && (
        <div className="p-3.5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/80 dark:bg-blue-950/30 text-blue-900 dark:text-blue-200 text-xs flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <span className="font-bold">Otorisasi Khusus Super Admin</span>
            <p className="leading-relaxed text-blue-800 dark:text-blue-300">
              Pengelolaan dan penyimpanan kredensial rahasia Payment Gateway dibatasi khusus untuk akun Google Super Admin terverifikasi (<strong>{superAdminEmail}</strong>). Jika saat ini Anda login dengan kredensial Admin standar, silakan hubungkan akun Google Super Admin untuk membuka hak simpan.
            </p>
          </div>
        </div>
      )}

      {encryptionConfigured === false && (
        <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-700/60 bg-amber-50/90 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 text-xs space-y-2">
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>INTEGRATIONS_ENCRYPTION_KEY Belum Dikonfigurasi di Vercel</span>
          </div>
          <p className="leading-relaxed text-amber-800 dark:text-amber-300">
            Kredensial Midtrans, Xendit, dan PayPal dilindungi enkripsi AES-256-GCM. Untuk menyimpan kredensial baru, Environment Variable <code className="px-1.5 py-0.5 rounded bg-amber-200/60 dark:bg-amber-900/50 font-mono font-bold">INTEGRATIONS_ENCRYPTION_KEY</code> wajib ditambahkan pada Vercel Dashboard (Settings &rarr; Environment Variables) lalu lakukan redeploy.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="font-semibold text-[11px] text-amber-900 dark:text-amber-200">Perintah generate 64-karakter hex:</span>
            <code className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 font-mono text-[11px] select-all border border-amber-200 dark:border-amber-800">openssl rand -hex 32</code>
          </div>
        </div>
      )}

      {encryptionConfigured === true && (
        <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Enkripsi Integrasi AES-256-GCM: Aktif &amp; Siap</span>
          </div>
          <span className="text-[11px] text-emerald-700 dark:text-emerald-400">Penyimpanan Terproteksi Neon</span>
        </div>
      )}

      {/* Midtrans */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <span className="text-xs font-bold text-slate-900 dark:text-white">Midtrans (QRIS &amp; Virtual Account)</span>
            {renderStatusPill(
              paymentGateways.midtrans.enabled,
              paymentGateways.midtrans.serverKey,
              paymentGateways.midtrans.isPlaceholder,
              paymentGateways.midtrans.hasServerKey,
              paymentGateways.midtrans.credentialSource
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={!isSuperAdmin || testingProvider === 'midtrans'}
              onClick={() => void handleTestGateway('midtrans')}
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded text-[11px] font-semibold cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-3 h-3 text-blue-600" />
              <span>{testingProvider === 'midtrans' ? 'Menguji...' : 'Test Koneksi'}</span>
            </button>
            <select
              disabled={!isSuperAdmin}
              value={paymentGateways.midtrans.environment}
              onChange={(e) =>
                setPaymentGateways((p) => ({
                  ...p,
                  midtrans: { ...p.midtrans, environment: e.target.value === 'production' ? 'production' : 'sandbox' },
                }))
              }
              className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded text-[11px] font-mono"
            >
              <option value="sandbox">Sandbox</option>
              <option value="production">Production</option>
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                disabled={!isSuperAdmin}
                checked={paymentGateways.midtrans.enabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setPaymentGateways((p) => ({ ...p, midtrans: { ...p.midtrans, enabled: checked } }));
                  setFormSettings((s) => ({ ...s, midtransEnabled: checked }));
                }}
              />
              <span>Aktif</span>
            </label>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            disabled={!isSuperAdmin}
            value={paymentGateways.midtrans.merchantId}
            onChange={(e) => setPaymentGateways((p) => ({ ...p, midtrans: { ...p.midtrans, merchantId: e.target.value } }))}
            placeholder={isSuperAdmin ? 'Merchant ID' : 'Disembunyikan (Super Admin)'}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono disabled:opacity-60"
          />
          <input
            type="text"
            disabled={!isSuperAdmin}
            value={paymentGateways.midtrans.clientKey}
            onChange={(e) => setPaymentGateways((p) => ({ ...p, midtrans: { ...p.midtrans, clientKey: e.target.value } }))}
            placeholder={isSuperAdmin ? 'Midtrans Client Key' : 'Disembunyikan (Super Admin)'}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono disabled:opacity-60"
          />
          <div className="relative">
            <input
              type={showGatewaySecrets.midtrans && isSuperAdmin ? 'text' : 'password'}
              disabled={!isSuperAdmin}
              value={paymentGateways.midtrans.serverKey}
              onChange={(e) => setPaymentGateways((p) => ({ ...p, midtrans: { ...p.midtrans, serverKey: e.target.value } }))}
              placeholder={isSuperAdmin ? 'Server Key (isi baru untuk mengganti)' : 'Disembunyikan (Super Admin)'}
              className="w-full pl-3 pr-9 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono disabled:opacity-60"
            />
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => setShowGatewaySecrets((s) => ({ ...s, midtrans: !s.midtrans }))}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
              >
                {showGatewaySecrets.midtrans ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
        </div>
        {probeResults.midtrans && (
          <p className={`text-[11px] font-medium ${probeResults.midtrans.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'}`}>
            {probeResults.midtrans.detail}
          </p>
        )}
      </div>

      {/* Xendit */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
            <span className="text-xs font-bold text-slate-900 dark:text-white">Xendit (Invoice, VA &amp; E-Wallet)</span>
            {renderStatusPill(
              paymentGateways.xendit.enabled,
              paymentGateways.xendit.secretKey,
              paymentGateways.xendit.isPlaceholder,
              paymentGateways.xendit.hasSecretKey,
              paymentGateways.xendit.credentialSource
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={!isSuperAdmin || testingProvider === 'xendit'}
              onClick={() => void handleTestGateway('xendit')}
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded text-[11px] font-semibold cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-3 h-3 text-indigo-600" />
              <span>{testingProvider === 'xendit' ? 'Menguji...' : 'Test Koneksi'}</span>
            </button>
            <select
              disabled={!isSuperAdmin}
              value={paymentGateways.xendit.environment}
              onChange={(e) =>
                setPaymentGateways((p) => ({
                  ...p,
                  xendit: { ...p.xendit, environment: e.target.value === 'production' ? 'production' : 'sandbox' },
                }))
              }
              className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded text-[11px] font-mono"
            >
              <option value="sandbox">Sandbox</option>
              <option value="production">Production</option>
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                disabled={!isSuperAdmin}
                checked={paymentGateways.xendit.enabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setPaymentGateways((p) => ({ ...p, xendit: { ...p.xendit, enabled: checked } }));
                  setFormSettings((s) => ({ ...s, xenditEnabled: checked }));
                }}
              />
              <span>Aktif</span>
            </label>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            disabled={!isSuperAdmin}
            value={paymentGateways.xendit.publicKey}
            onChange={(e) => setPaymentGateways((p) => ({ ...p, xendit: { ...p.xendit, publicKey: e.target.value } }))}
            placeholder={isSuperAdmin ? 'Xendit Public Key' : 'Disembunyikan (Super Admin)'}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono disabled:opacity-60"
          />
          <div className="relative">
            <input
              type={showGatewaySecrets.xendit && isSuperAdmin ? 'text' : 'password'}
              disabled={!isSuperAdmin}
              value={paymentGateways.xendit.secretKey}
              onChange={(e) => setPaymentGateways((p) => ({ ...p, xendit: { ...p.xendit, secretKey: e.target.value } }))}
              placeholder={isSuperAdmin ? 'Secret Key (isi baru untuk mengganti)' : 'Disembunyikan (Super Admin)'}
              className="w-full pl-3 pr-9 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono disabled:opacity-60"
            />
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => setShowGatewaySecrets((s) => ({ ...s, xendit: !s.xendit }))}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
              >
                {showGatewaySecrets.xendit ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
          <div className="relative">
            <input
              type={showGatewaySecrets.xendit && isSuperAdmin ? 'text' : 'password'}
              disabled={!isSuperAdmin}
              value={paymentGateways.xendit.webhookToken}
              onChange={(e) => setPaymentGateways((p) => ({ ...p, xendit: { ...p.xendit, webhookToken: e.target.value } }))}
              placeholder={isSuperAdmin ? 'Webhook Verification Token' : 'Disembunyikan (Super Admin)'}
              className="w-full pl-3 pr-9 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono disabled:opacity-60"
            />
          </div>
        </div>
        {probeResults.xendit && (
          <p className={`text-[11px] font-medium ${probeResults.xendit.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'}`}>
            {probeResults.xendit.detail}
          </p>
        )}
      </div>

      {/* PayPal */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-sky-700 dark:text-sky-400" />
            <span className="text-xs font-bold text-slate-900 dark:text-white">PayPal (USD Checkout)</span>
            {renderStatusPill(
              paymentGateways.paypal.enabled,
              paymentGateways.paypal.clientSecret,
              paymentGateways.paypal.isPlaceholder,
              paymentGateways.paypal.hasClientSecret,
              paymentGateways.paypal.credentialSource
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={!isSuperAdmin || testingProvider === 'paypal'}
              onClick={() => void handleTestGateway('paypal')}
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded text-[11px] font-semibold cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-3 h-3 text-sky-600" />
              <span>{testingProvider === 'paypal' ? 'Menguji...' : 'Test Koneksi'}</span>
            </button>
            <select
              disabled={!isSuperAdmin}
              value={paymentGateways.paypal.environment}
              onChange={(e) =>
                setPaymentGateways((p) => ({
                  ...p,
                  paypal: { ...p.paypal, environment: e.target.value === 'live' ? 'live' : 'sandbox' },
                }))
              }
              className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded text-[11px] font-mono"
            >
              <option value="sandbox">Sandbox</option>
              <option value="live">Live</option>
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                disabled={!isSuperAdmin}
                checked={paymentGateways.paypal.enabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setPaymentGateways((p) => ({ ...p, paypal: { ...p.paypal, enabled: checked } }));
                  setFormSettings((s) => ({ ...s, paypalEnabled: checked }));
                }}
              />
              <span>Aktif</span>
            </label>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            disabled={!isSuperAdmin}
            value={paymentGateways.paypal.clientId}
            onChange={(e) => setPaymentGateways((p) => ({ ...p, paypal: { ...p.paypal, clientId: e.target.value } }))}
            placeholder={isSuperAdmin ? 'PayPal Client ID' : 'Disembunyikan (Super Admin)'}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono disabled:opacity-60"
          />
          <div className="relative">
            <input
              type={showGatewaySecrets.paypal && isSuperAdmin ? 'text' : 'password'}
              disabled={!isSuperAdmin}
              value={paymentGateways.paypal.clientSecret}
              onChange={(e) => setPaymentGateways((p) => ({ ...p, paypal: { ...p.paypal, clientSecret: e.target.value } }))}
              placeholder={isSuperAdmin ? 'PayPal Client Secret' : 'Disembunyikan (Super Admin)'}
              className="w-full pl-3 pr-9 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono disabled:opacity-60"
            />
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => setShowGatewaySecrets((s) => ({ ...s, paypal: !s.paypal }))}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
              >
                {showGatewaySecrets.paypal ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
          <input
            type="text"
            disabled={!isSuperAdmin}
            value={paymentGateways.paypal.webhookId || ''}
            onChange={(e) => setPaymentGateways((p) => ({ ...p, paypal: { ...p.paypal, webhookId: e.target.value } }))}
            placeholder={isSuperAdmin ? 'PayPal Webhook ID' : 'Disembunyikan (Super Admin)'}
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono disabled:opacity-60"
          />
          <input
            type="email"
            disabled={!isSuperAdmin}
            value={paymentGateways.paypal.businessEmail}
            onChange={(e) => setPaymentGateways((p) => ({ ...p, paypal: { ...p.paypal, businessEmail: e.target.value } }))}
            placeholder="PayPal Business Email"
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-xs font-mono disabled:opacity-60"
          />
        </div>
        {probeResults.paypal && (
          <p className={`text-[11px] font-medium ${probeResults.paypal.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'}`}>
            {probeResults.paypal.detail}
          </p>
        )}
      </div>

      {isSuperAdmin && (
        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={savingGateways || !gatewaysLoaded}
            onClick={() => void handleSaveGateways()}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingGateways ? 'Menyimpan...' : 'Simpan API Key Payment Gateway'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
