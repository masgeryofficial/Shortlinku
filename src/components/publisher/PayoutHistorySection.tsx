import React, { useMemo } from 'react';
import { jsPDF } from 'jspdf';
import { FileDown, Receipt, TrendingUp } from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { LinkClick, Withdrawal } from '../../types';
import { useCurrency } from '../../context/CurrencyContext';

interface PayoutHistorySectionProps {
  clicks: LinkClick[];
  withdrawals: Withdrawal[];
  publisherName: string;
  publisherEmail: string;
}

export function PayoutHistorySection({
  clicks,
  withdrawals,
  publisherName,
  publisherEmail,
}: PayoutHistorySectionProps) {
  const { formatMoney, currency } = useCurrency();

  const monthlyStats = useMemo(() => {
    const map = new Map<
      string,
      { month: string; validClicks: number; earningsUsd: number; payoutsUsd: number; payoutCount: number }
    >();

    for (const c of clicks) {
      const m = String(c.createdAt || '').slice(0, 7) || new Date().toISOString().slice(0, 7);
      const cur = map.get(m) || { month: m, validClicks: 0, earningsUsd: 0, payoutsUsd: 0, payoutCount: 0 };
      if (c.isValid) cur.validClicks += 1;
      cur.earningsUsd += Number(c.earnedAmount || 0);
      map.set(m, cur);
    }

    for (const w of withdrawals) {
      const m = String(w.createdAt || '').slice(0, 7) || new Date().toISOString().slice(0, 7);
      const cur = map.get(m) || { month: m, validClicks: 0, earningsUsd: 0, payoutsUsd: 0, payoutCount: 0 };
      cur.payoutsUsd += Number(w.amount || 0);
      cur.payoutCount += 1;
      map.set(m, cur);
    }

    if (map.size === 0) {
      const curMonth = new Date().toISOString().slice(0, 7);
      map.set(curMonth, { month: curMonth, validClicks: 0, earningsUsd: 0, payoutsUsd: 0, payoutCount: 0 });
    }

    return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
  }, [clicks, withdrawals]);

  const downloadMonthlyReportPdf = (row: {
    month: string;
    validClicks: number;
    earningsUsd: number;
    payoutsUsd: number;
    payoutCount: number;
  }) => {
    const doc = new jsPDF();
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 210, 34, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.text('SHORTLINKU — LAPORAN PENDAPATAN BULANAN', 16, 16);
    doc.setFontSize(10);
    doc.text(`Periode: ${row.month} · Mata Uang Tampilan: ${currency}`, 16, 25);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(11);
    doc.text(`Publisher: ${publisherName}`, 16, 48);
    doc.text(`Email: ${publisherEmail}`, 16, 56);
    doc.text(`Tanggal Unduh: ${new Date().toLocaleDateString('id-ID')}`, 16, 64);

    doc.setDrawColor(203, 213, 225);
    doc.line(16, 72, 194, 72);

    doc.setFontSize(12);
    doc.text('Ringkasan Kinerja & Monetisasi', 16, 84);
    doc.setFontSize(11);
    doc.text(`• Total Klik Valid: ${row.validClicks.toLocaleString('id-ID')}`, 20, 96);
    doc.text(`• Estimasi Pendapatan Link: ${formatMoney(row.earningsUsd)}`, 20, 105);
    doc.text(`• Jumlah Transaksi Payout: ${row.payoutCount}`, 20, 114);
    doc.text(`• Total Dana Ditarik: ${formatMoney(row.payoutsUsd)}`, 20, 123);

    doc.line(16, 136, 194, 136);
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Dokumen laporan resmi dihasilkan otomatis dari dashboard Publisher Shortlinku.', 16, 146);

    doc.save(`shortlinku-laporan-pendapatan-${row.month}.pdf`);
  };

  const downloadReceiptPdf = (w: Withdrawal) => {
    const doc = new jsPDF();
    doc.setFillColor(37, 99, 235);
    doc.rect(0, 0, 210, 34, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.text('STRUK PEMBAYARAN PAYOUT PUBLISHER', 16, 16);
    doc.setFontSize(10);
    doc.text(`ID Transaksi: ${w.id}`, 16, 25);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(11);
    const lines = [
      `Penerima: ${publisherName} (${publisherEmail})`,
      `Tanggal Pengajuan: ${new Date(w.createdAt).toLocaleString('id-ID')}`,
      `Metode Pencairan: ${w.method}`,
      `Rekening / Akun Tujuan: ${w.accountName} · ${w.accountNumber}`,
      `Status Pembayaran: ${String(w.status).toUpperCase()}`,
      `Nominal Payout (USD): $${Number(w.amount || 0).toFixed(2)}`,
      `Nilai Konversi (${currency}): ${formatMoney(Number(w.amount || 0))}`,
    ];
    lines.forEach((line, i) => {
      doc.text(line, 16, 50 + i * 10);
    });

    doc.setDrawColor(203, 213, 225);
    doc.line(16, 126, 194, 126);
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Terima kasih telah bermitra dengan jaringan monetisasi Shortlinku.', 16, 136);

    doc.save(`struk-payout-${w.id}.pdf`);
  };

  return (
    <div className="space-y-6">
      {/* Earnings Growth Line Chart */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-600" />
              <span>Grafik Pertumbuhan Pendapatan Bulanan</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Perbandingan estimasi pendapatan bulanan dan total pencairan dana (USD dasar)
            </p>
          </div>
        </div>

        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={monthlyStats} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" opacity={0.5} />
              <XAxis dataKey="month" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip
                contentStyle={{ fontSize: '12px', borderRadius: '10px' }}
                formatter={(value: any, name: any) => [
                  formatMoney(Number(value || 0)),
                  name === 'earningsUsd' ? 'Pendapatan' : 'Pencairan',
                ]}
              />
              <Line
                type="monotone"
                dataKey="earningsUsd"
                name="earningsUsd"
                stroke="#16A34A"
                strokeWidth={2.5}
                dot={{ r: 4 }}
              />
              <Line
                type="monotone"
                dataKey="payoutsUsd"
                name="payoutsUsd"
                stroke="#2563EB"
                strokeWidth={2}
                dot={{ r: 3 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Monthly PDF Earnings Reports */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Laporan Pendapatan Bulanan (Ekspor PDF)
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">jsPDF Report Generator</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
                <th className="px-4 py-3 text-left font-semibold">Bulan</th>
                <th className="px-4 py-3 text-right font-semibold">Klik Valid</th>
                <th className="px-4 py-3 text-right font-semibold">Pendapatan</th>
                <th className="px-4 py-3 text-right font-semibold">Dana Ditarik</th>
                <th className="px-4 py-3 text-right font-semibold">Laporan PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
              {monthlyStats
                .slice()
                .reverse()
                .map((row) => (
                  <tr key={row.month} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">{row.month}</td>
                    <td className="px-4 py-3 text-right">{row.validClicks.toLocaleString('id-ID')}</td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatMoney(row.earningsUsd)}
                    </td>
                    <td className="px-4 py-3 text-right">{formatMoney(row.payoutsUsd)}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => downloadMonthlyReportPdf(row)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        <span>Download PDF</span>
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Withdrawal Receipts Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Receipt className="w-4 h-4 text-blue-600" />
            <span>Struk Pembayaran Penarikan Dana ({withdrawals.length})</span>
          </h3>
        </div>
        {withdrawals.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada riwayat penarikan dana. Ajukan pencairan dana di menu Penarikan untuk mencetak struk PDF.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
                  <th className="px-4 py-3 text-left font-semibold">Tanggal</th>
                  <th className="px-4 py-3 text-left font-semibold">Metode &amp; Tujuan</th>
                  <th className="px-4 py-3 text-right font-semibold">Nominal</th>
                  <th className="px-4 py-3 text-left font-semibold">Status</th>
                  <th className="px-4 py-3 text-right font-semibold">Struk PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                {withdrawals.map((w) => (
                  <tr key={w.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {new Date(w.createdAt).toLocaleDateString('id-ID')}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900 dark:text-white">{w.method}</p>
                      <p className="text-[11px] text-slate-500">{w.accountName} · {w.accountNumber}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-slate-900 dark:text-white">
                      {formatMoney(Number(w.amount || 0))}
                    </td>
                    <td className="px-4 py-3">
                      <span className="capitalize font-semibold text-xs text-blue-700 dark:text-blue-400">
                        {w.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => downloadReceiptPdf(w)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        <span>Unduh Struk</span>
                      </button>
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
