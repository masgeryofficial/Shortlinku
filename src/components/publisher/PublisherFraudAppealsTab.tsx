import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, Send } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { useCurrency } from '../../context/CurrencyContext';
import { FraudAlert, TrafficAppeal, Website } from '../../types';

interface PublisherFraudAppealsTabProps {
  websites: Website[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function PublisherFraudAppealsTab({ websites, onNotify }: PublisherFraudAppealsTabProps) {
  const { formatMoney } = useCurrency();
  const [qualityScore, setQualityScore] = useState(98);
  const [alerts, setAlerts] = useState<FraudAlert[]>([]);
  const [appeals, setAppeals] = useState<TrafficAppeal[]>([]);
  const [loading, setLoading] = useState(true);

  const [fraudAlertId, setFraudAlertId] = useState('');
  const [websiteDomain, setWebsiteDomain] = useState('');
  const [message, setMessage] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/publisher/fraud-appeals', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        setQualityScore(Number(data?.qualityScore ?? 98));
        setAlerts(Array.isArray(data?.alerts) ? data.alerts : []);
        setAppeals(Array.isArray(data?.appeals) ? data.appeals : []);
      }
    } catch {
      // ignore transient errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    setSubmitting(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/publisher/appeals', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          fraudAlertId: fraudAlertId || undefined,
          websiteDomain: websiteDomain.trim() || undefined,
          message: message.trim(),
          evidenceUrl: evidenceUrl.trim() || undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'Gagal mengirim banding.');
      setFraudAlertId('');
      setMessage('');
      setEvidenceUrl('');
      await loadData();
      onNotify('success', 'Pengajuan banding trafik telah dikirim untuk ditinjau Admin.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengajukan banding.');
    } finally {
      setSubmitting(false);
    }
  };

  const totalHeldUsd = alerts
    .filter((a) => a.status !== 'resolved')
    .reduce((s, a) => s + Number(a.heldAmountUsd || 0), 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          Traffic &amp; Compliance — Kualitas Trafik &amp; Pengajuan Banding
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Pantau skor kualitas lalu lintas website Anda, kepatuhan kebijakan iklan, potongan invalid traffic, serta ajukan banding jika mendeteksi false positive.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Traffic Quality Score</p>
          <p
            className={`text-2xl font-bold mt-1 font-mono tabular-nums ${
              qualityScore >= 80
                ? 'text-emerald-700 dark:text-emerald-400'
                : qualityScore >= 55
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-red-700 dark:text-red-400'
            }`}
          >
            {qualityScore} / 100
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Dana Ditahan (Invalid Traffic Hold)</p>
          <p className="text-2xl font-bold text-amber-700 dark:text-amber-400 mt-1 font-mono tabular-nums">
            {formatMoney(totalHeldUsd)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Peringatan / Banding</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 font-mono tabular-nums">
            {alerts.length} / {appeals.length}
          </p>
        </div>
      </div>

      {/* Fraud Alerts List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-white">
          <ShieldAlert className="w-4 h-4 text-amber-600" />
          <span>Log Deteksi Invalid Traffic ({alerts.length})</span>
        </div>
        {loading ? (
          <p className="p-5 text-xs text-slate-500">Memuat data deteksi fraud...</p>
        ) : alerts.length === 0 ? (
          <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
            Bersih! Tidak ada peringatan invalid traffic atau penyalahgunaan klik pada akun Anda.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <th className="py-2.5 px-4">Waktu</th>
                  <th className="py-2.5 px-4">Alasan Deteksi</th>
                  <th className="py-2.5 px-4">Negara / IP</th>
                  <th className="py-2.5 px-4 text-right">Dana Ditahan</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {alerts.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(a.createdAt).toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-white">
                      {a.reason} ({a.severity.toUpperCase()})
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">
                      {a.country} · {a.ipMasked}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                      {formatMoney(a.heldAmountUsd)}
                    </td>
                    <td className="py-2.5 px-4 uppercase font-semibold">{a.status}</td>
                    <td className="py-2.5 px-4 text-right">
                      {a.status === 'open' && (
                        <button
                          type="button"
                          onClick={() => setFraudAlertId(a.id)}
                          className="text-blue-700 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                        >
                          Banding Alert Ini
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Appeal Submission Form */}
      <form
        onSubmit={handleSubmitAppeal}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
      >
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">Ajukan Banding Trafik ke Admin</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Website / Domain Terkait
            </label>
            <select
              value={websiteDomain}
              onChange={(e) => setWebsiteDomain(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">Semua Domain / Umum</option>
              {websites.map((w) => (
                <option key={w.id} value={w.domain}>
                  {w.domain}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              ID Peringatan Fraud (Opsional)
            </label>
            <input
              type="text"
              value={fraudAlertId}
              onChange={(e) => setFraudAlertId(e.target.value)}
              placeholder="frd_..."
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-mono bg-white dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Bukti / URL Referensi Sumber Trafik (Google Search Console / Analytics - Opsional)
          </label>
          <input
            type="url"
            value={evidenceUrl}
            onChange={(e) => setEvidenceUrl(e.target.value)}
            placeholder="https://..."
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Penjelasan Lengkap Sumber Trafik *
          </label>
          <textarea
            rows={3}
            required
            minLength={10}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Jelaskan asal lonjakan trafik (misal kampanye media sosial organik, artikel viral, dsb.)..."
            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{submitting ? 'Mengirim...' : 'Kirim Banding'}</span>
        </button>
      </form>

      {/* Appeal History */}
      {appeals.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm text-slate-900 dark:text-white">
            Riwayat Banding Anda
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {appeals.map((ap) => (
              <div key={ap.id} className="p-4 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                    {ap.id} {ap.websiteDomain ? `· ${ap.websiteDomain}` : ''}
                  </span>
                  <span
                    className={`font-bold uppercase ${
                      ap.status === 'approved'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : ap.status === 'rejected'
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {ap.status}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">{ap.message}</p>
                {ap.adminNote && (
                  <p className="text-xs text-blue-700 dark:text-blue-400 font-medium">
                    Catatan Admin ({ap.reviewedBy || 'Admin'}): {ap.adminNote}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
