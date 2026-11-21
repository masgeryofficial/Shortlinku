import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { isSafeHttpUrl } from '../../lib/defaults';
import { createAdCampaignDoc, writeAuditLog } from '../../lib/dbService';
import {
  AdCampaign,
  AdType,
  AdvertiserActivityType,
  BannerSize,
  BiddingStrategy,
  GeoTargetingMode,
  UserRole,
} from '../../types';

interface BulkCsvCampaignModalProps {
  open: boolean;
  onClose: () => void;
  advertiserId: string;
  userRole: UserRole;
  blockedDomains: string;
  popupAdsEnabled: boolean;
  onRecordActivity: (payload: {
    type: AdvertiserActivityType;
    title: string;
    description: string;
    status?: string;
    relatedId?: string;
  }) => Promise<void>;
  onImported: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

interface ParsedCsvCampaignRow {
  rowIndex: number;
  name: string;
  title: string;
  description: string;
  destinationUrl: string;
  adType: AdType;
  bannerSize: BannerSize;
  pricingModel: 'cpm' | 'cpc';
  biddingStrategy: BiddingStrategy;
  bidRate: number;
  dailyBudget: number;
  totalBudget: number;
  geoTargetingMode: GeoTargetingMode;
  geoTargetCountries: string[];
  imageUrl?: string;
  startDate?: string;
  endDate?: string;
  errors: string[];
}

const VALID_AD_TYPES: AdType[] = [
  'banner',
  'image',
  'native',
  'text',
  'display',
  'popup',
  'interstitial',
  'video',
  'sponsored_link',
];

const VALID_BANNER_SIZES: BannerSize[] = [
  '728x90',
  '468x60',
  '300x250',
  '336x280',
  '160x600',
  '320x100',
  'responsive',
];

function parseCsvMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field.trim());
        if (row.some((cell) => cell !== '')) rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field.trim());
        if (row.some((cell) => cell !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

const SAMPLE_CSV = `name,title,description,destinationUrl,adType,bannerSize,pricingModel,biddingStrategy,bidRate,dailyBudget,totalBudget,geoMode,geoCountries,startDate,endDate
Promo Cloud Hosting A,Diskon Cloud Hosting 50%,Server cepat NVMe mulai Rp15rb/bln,https://contohbisnis.id/promo-hosting,banner,300x250,cpc,manual_cpc,0.35,15,150,include,Indonesia;Singapore,2026-11-16,2026-12-16
Flash Sale SaaS B,Coba Gratis 14 Hari Tools SEO,Tingkatkan ranking website Anda lebih cepat,https://contohbisnis.id/seo-tools,interstitial,responsive,cpm,auto_optimize_conversions,2.80,25,250,exclude,North Korea,2026-11-16,`;

export function BulkCsvCampaignModal({
  open,
  onClose,
  advertiserId,
  userRole,
  blockedDomains,
  popupAdsEnabled,
  onRecordActivity,
  onImported,
  onNotify,
}: BulkCsvCampaignModalProps) {
  const [csvText, setCsvText] = useState('');
  const [importing, setImporting] = useState(false);

  const parsedRows: ParsedCsvCampaignRow[] = useMemo(() => {
    const matrix = parseCsvMatrix(csvText);
    if (matrix.length < 2) return [];

    const headers = matrix[0].map((h) => h.toLowerCase().replace(/\s+/g, '_'));
    const idxOf = (...candidates: string[]) => {
      for (const c of candidates) {
        const idx = headers.indexOf(c);
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const iName = idxOf('name', 'campaign_name');
    const iTitle = idxOf('title', 'ad_title');
    const iDesc = idxOf('description', 'ad_description');
    const iUrl = idxOf('destinationurl', 'destination_url', 'url', 'link');
    const iType = idxOf('adtype', 'ad_type', 'type');
    const iSize = idxOf('bannersize', 'banner_size', 'size');
    const iModel = idxOf('pricingmodel', 'pricing_model', 'model');
    const iStrategy = idxOf('biddingstrategy', 'bidding_strategy', 'strategy');
    const iBid = idxOf('bidrate', 'bid_rate', 'bid', 'cpc');
    const iDaily = idxOf('dailybudget', 'daily_budget');
    const iTotal = idxOf('totalbudget', 'total_budget', 'budget');
    const iGeoMode = idxOf('geomode', 'geo_mode', 'geotargetingmode');
    const iGeoCountries = idxOf('geocountries', 'geo_countries', 'countries');
    const iImage = idxOf('imageurl', 'image_url', 'banner_url');
    const iStart = idxOf('startdate', 'start_date');
    const iEnd = idxOf('enddate', 'end_date');

    const todayStr = new Date().toISOString().slice(0, 10);

    return matrix.slice(1).map((cols, idx) => {
      const getVal = (i: number) => (i >= 0 && i < cols.length ? cols[i].trim() : '');
      const errors: string[] = [];

      const name = getVal(iName);
      const title = getVal(iTitle) || name;
      const description = getVal(iDesc);
      const rawUrl = getVal(iUrl);
      const rawType = (getVal(iType) || 'banner').toLowerCase() as AdType;
      const rawSize = (getVal(iSize) || '300x250').toLowerCase() as BannerSize;
      const rawModel = (getVal(iModel) || 'cpm').toLowerCase() as 'cpm' | 'cpc';
      const rawStrategy = (getVal(iStrategy) || 'manual_cpc').toLowerCase();
      const bidRate = Number(getVal(iBid) || '2.0');
      const dailyBudget = Number(getVal(iDaily) || '10');
      const totalBudget = Number(getVal(iTotal) || '50');
      const rawGeoMode = (getVal(iGeoMode) || 'all').toLowerCase() as GeoTargetingMode;
      const rawGeoList = getVal(iGeoCountries);
      const imageUrl = getVal(iImage) || undefined;
      const startDate = getVal(iStart) || todayStr;
      const endDate = getVal(iEnd) || undefined;

      if (!name || name.length > 150) errors.push('Nama kampanye wajib (maks 150 karakter)');
      if (!title || title.length > 160) errors.push('Judul iklan wajib (maks 160 karakter)');

      const urlCheck = isSafeHttpUrl(rawUrl, blockedDomains);
      if (!urlCheck.valid || !urlCheck.normalized) {
        errors.push(urlCheck.reason || 'Destination URL tidak valid');
      }

      const adType: AdType = VALID_AD_TYPES.includes(rawType) ? rawType : 'banner';
      if (!VALID_AD_TYPES.includes(rawType)) {
        errors.push(`adType "${rawType}" tidak dikenali`);
      }
      if (adType === 'popup' && !popupAdsEnabled) {
        errors.push('Pop-up Ads sedang dinonaktifkan admin');
      }

      const bannerSize: BannerSize = VALID_BANNER_SIZES.includes(rawSize) ? rawSize : 'responsive';
      const pricingModel: 'cpm' | 'cpc' = rawModel === 'cpc' ? 'cpc' : 'cpm';
      const biddingStrategy: BiddingStrategy =
        rawStrategy === 'auto_optimize_conversions' || rawStrategy === 'auto'
          ? 'auto_optimize_conversions'
          : 'manual_cpc';

      if (!Number.isFinite(bidRate) || bidRate <= 0) errors.push('Bid rate harus > 0');
      if (!Number.isFinite(dailyBudget) || dailyBudget <= 0) errors.push('Daily budget harus > 0');
      if (!Number.isFinite(totalBudget) || totalBudget < dailyBudget) {
        errors.push('Total budget harus >= daily budget');
      }

      const geoTargetingMode: GeoTargetingMode =
        rawGeoMode === 'include' || rawGeoMode === 'exclude' ? rawGeoMode : 'all';
      const geoTargetCountries = rawGeoList
        ? rawGeoList
            .split(/[;|]/)
            .map((c) => c.trim())
            .filter(Boolean)
            .slice(0, 250)
        : [];

      return {
        rowIndex: idx + 2,
        name,
        title,
        description,
        destinationUrl: urlCheck.normalized || rawUrl,
        adType,
        bannerSize,
        pricingModel,
        biddingStrategy,
        bidRate: Number.isFinite(bidRate) ? bidRate : 1,
        dailyBudget: Number.isFinite(dailyBudget) ? dailyBudget : 10,
        totalBudget: Number.isFinite(totalBudget) ? totalBudget : 50,
        geoTargetingMode,
        geoTargetCountries,
        imageUrl,
        startDate,
        endDate,
        errors,
      };
    });
  }, [csvText, blockedDomains, popupAdsEnabled]);

  const validRows = useMemo(() => parsedRows.filter((r) => r.errors.length === 0), [parsedRows]);

  if (!open) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob(['\uFEFF' + SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'shortlinku-bulk-campaigns-template.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleBulkCreate = async () => {
    if (validRows.length === 0) {
      onNotify('error', 'Tidak ada baris CSV yang valid untuk diimpor.');
      return;
    }
    setImporting(true);
    let createdCount = 0;
    try {
      for (const row of validRows) {
        const cmp: AdCampaign = await createAdCampaignDoc(advertiserId, {
          name: row.name,
          adType: row.adType,
          bannerSize: row.bannerSize,
          title: row.title,
          description: row.description,
          destinationUrl: row.destinationUrl,
          imageUrl: row.imageUrl,
          pricingModel: row.pricingModel,
          biddingStrategy: row.biddingStrategy,
          bidRate: row.bidRate,
          dailyBudget: row.dailyBudget,
          totalBudget: row.totalBudget,
          geoTargetingMode: row.geoTargetingMode,
          geoTargetCountries: row.geoTargetCountries,
          startDate: row.startDate,
          endDate: row.endDate,
        });
        createdCount++;
        await writeAuditLog(
          advertiserId,
          userRole,
          'CAMPAIGN_BULK_CREATED',
          'ad_campaign',
          cmp.id,
          `Bulk CSV: ${cmp.name}`
        );
        void onRecordActivity({
          type: 'campaign_status',
          title: `Kampanye Bulk CSV: ${cmp.name}`,
          description: `Dibuat via Import CSV (Budget $${cmp.totalBudget.toFixed(2)}, ${cmp.pricingModel.toUpperCase()} $${cmp.bidRate.toFixed(2)}).`,
          status: 'pending_review',
          relatedId: cmp.id,
        });
      }
      await onImported();
      onNotify(
        'success',
        `${createdCount} kampanye berhasil dibuat secara massal dan dikirim ke antrean moderasi.`
      );
      setCsvText('');
      onClose();
    } catch (err: any) {
      onNotify(
        'error',
        `Berhasil membuat ${createdCount} kampanye, terhenti dengan error: ${err?.message || 'Gagal menyimpan kampanye.'}`
      );
      if (createdCount > 0) await onImported();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl max-w-4xl w-full p-6 space-y-5 my-auto">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Import Massal Kampanye Iklan via CSV
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Unggah file CSV berisi konfigurasi anggaran, tautan tujuan, format iklan, dan aturan geo-targeting untuk membuat banyak kampanye sekaligus.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal import CSV"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Upload & Template Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Pilih File CSV</span>
              <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="hidden" />
            </label>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh Template CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setCsvText(SAMPLE_CSV)}
              className="px-3 py-2 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Muat Contoh Data
            </button>
          </div>
          {parsedRows.length > 0 && (
            <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
              Valid: <strong className="text-emerald-700 dark:text-emerald-400">{validRows.length}</strong> / Total:{' '}
              <strong>{parsedRows.length}</strong> baris
            </span>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Isi CSV (Header wajib: name, title, destinationUrl, pricingModel, bidRate, dailyBudget, totalBudget)
          </label>
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="Tempel isi file CSV Anda di sini atau unggah file CSV di atas..."
            className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 dark:text-slate-100 rounded-lg text-xs font-mono"
          />
        </div>

        {/* Parsed Preview Table */}
        {parsedRows.length > 0 && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="max-h-56 overflow-y-auto overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="py-2 px-3">Baris</th>
                    <th className="py-2 px-3">Nama &amp; URL</th>
                    <th className="py-2 px-3">Format / Model</th>
                    <th className="py-2 px-3 text-right">Budget (Harian / Total)</th>
                    <th className="py-2 px-3">Geo-Targeting</th>
                    <th className="py-2 px-3">Validasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {parsedRows.map((row) => {
                    const isValid = row.errors.length === 0;
                    return (
                      <tr key={row.rowIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-500">
                          #{row.rowIndex}
                        </td>
                        <td className="py-2 px-3 max-w-[220px]">
                          <p className="font-bold text-slate-900 dark:text-white truncate">{row.name || '—'}</p>
                          <p className="text-[11px] font-mono text-slate-500 truncate">{row.destinationUrl || '—'}</p>
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-700 dark:text-slate-300">
                          {row.adType} · {row.pricingModel.toUpperCase()} ${row.bidRate.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          ${row.dailyBudget.toFixed(0)} / ${row.totalBudget.toFixed(0)}
                        </td>
                        <td className="py-2 px-3 text-[11px] text-slate-600 dark:text-slate-300">
                          {row.geoTargetingMode === 'all'
                            ? 'Semua Negara'
                            : `${row.geoTargetingMode.toUpperCase()}: ${row.geoTargetCountries.length} negara`}
                        </td>
                        <td className="py-2 px-3">
                          {isValid ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Siap</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-start gap-1 text-red-700 dark:text-red-400 text-[11px]">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{row.errors.join('; ')}</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={importing || validRows.length === 0}
            onClick={() => void handleBulkCreate()}
            className="px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white rounded-lg text-xs font-semibold cursor-pointer"
          >
            {importing
              ? 'Mengimpor Kampanye...'
              : `Buat ${validRows.length} Kampanye Valid`}
          </button>
        </div>
      </div>
    </div>
  );
}
