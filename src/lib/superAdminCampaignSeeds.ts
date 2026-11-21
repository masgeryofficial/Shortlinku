import type { AdCampaign, AdType, BannerSize, PricingModel } from '../types';

export const SUPER_ADMIN_EMAIL = 'nadiafebriana310@gmail.com';
export const SUPER_ADMIN_DEFAULT_UID = 'xJJztz1MISfwDHfLCV6LoZ0inlI2';

interface PromoSeedSpec {
  id: string;
  brand: string;
  badge: string;
  name: string;
  title: string;
  description: string;
  callToAction: string;
  destinationUrl: string;
  adType: AdType;
  bannerSize: BannerSize;
  pricingModel: PricingModel;
  bidRate: number;
  dailyBudget: number;
  totalBudget: number;
  c1: string;
  c2: string;
  accent: string;
  offerTag: string;
  category: string;
  videoUrl?: string;
}

function escXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toBase64Utf8(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8').toString('base64');
  }
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function buildPromoBannerSvgDataUri(spec: PromoSeedSpec): string {
  const isWide = spec.bannerSize === '728x90' || spec.bannerSize === '970x250' || spec.bannerSize === '468x60' || spec.bannerSize === '320x100' || spec.bannerSize === '320x50';
  const w = isWide ? 720 : 640;
  const h = isWide ? 240 : 360;
  const host = (() => {
    try {
      return new URL(spec.destinationUrl).hostname.replace(/^www\./, '');
    } catch {
      return 'promo.id';
    }
  })();

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${spec.c1}"/>
      <stop offset="100%" stop-color="${spec.c2}"/>
    </linearGradient>
    <linearGradient id="shine" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="rgba(255,255,255,0.22)"/>
      <stop offset="100%" stop-color="rgba(255,255,255,0.02)"/>
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" rx="20" fill="url(#bg)"/>
  <circle cx="${w - 60}" cy="48" r="110" fill="rgba(255,255,255,0.10)"/>
  <circle cx="${w - 130}" cy="${h - 20}" r="85" fill="rgba(255,255,255,0.08)"/>
  <rect x="24" y="22" width="${Math.min(260, spec.badge.length * 9 + 34)}" height="28" rx="14" fill="rgba(255,255,255,0.18)" stroke="rgba(255,255,255,0.35)" stroke-width="1"/>
  <text x="40" y="40" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="12" font-weight="800" fill="#ffffff" letter-spacing="0.8">${escXml(spec.badge.toUpperCase())}</text>
  <rect x="${w - 178}" y="22" width="154" height="30" rx="10" fill="${spec.accent}"/>
  <text x="${w - 101}" y="42" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="12" font-weight="800" fill="#0f172a">${escXml(spec.offerTag)}</text>
  <text x="26" y="${isWide ? 96 : 115}" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="${isWide ? 28 : 34}" font-weight="900" fill="#ffffff">${escXml(spec.brand)}</text>
  <text x="26" y="${isWide ? 128 : 156}" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="${isWide ? 16 : 18}" font-weight="700" fill="rgba(255,255,255,0.95)">${escXml(spec.title.slice(0, 48))}</text>
  <text x="26" y="${isWide ? 154 : 190}" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="13" font-weight="500" fill="rgba(255,255,255,0.82)">${escXml(spec.description.slice(0, 62))}</text>
  <rect x="24" y="${h - 62}" width="${w - 48}" height="42" rx="12" fill="url(#shine)" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
  <text x="40" y="${h - 36}" font-family="ui-monospace,SFMono-Regular,Menlo,sans-serif" font-size="13" font-weight="700" fill="rgba(255,255,255,0.9)">${escXml(host)}  ·  ${escXml(spec.adType.toUpperCase())} ${escXml(spec.bannerSize)}</text>
  <rect x="${w - 196}" y="${h - 55}" width="160" height="28" rx="8" fill="#ffffff"/>
  <text x="${w - 116}" y="${h - 36}" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="12" font-weight="800" fill="${spec.c1}">${escXml(spec.callToAction.slice(0, 18))} →</text>
</svg>`;

  return `data:image/svg+xml;base64,${toBase64Utf8(svg)}`;
}

const PROMO_SPECS: PromoSeedSpec[] = [
  {
    id: 'cmp_sa_promo_01',
    brand: 'Shopee Indonesia',
    badge: 'Marketplace Resmi',
    name: 'Promo 01 · Shopee Super Flash Sale',
    title: 'Shopee Flash Sale Diskon s/d 90% + Gratis Ongkir',
    description: 'Belanja kebutuhan harian, gadget, dan fashion di Shopee dengan voucher cashback ekstra hari ini.',
    callToAction: 'Belanja Shopee',
    destinationUrl: 'https://shopee.co.id',
    adType: 'banner',
    bannerSize: '728x90',
    pricingModel: 'cpm',
    bidRate: 3.2,
    dailyBudget: 20,
    totalBudget: 200,
    c1: '#EE4D2D',
    c2: '#FF7337',
    accent: '#FEF08A',
    offerTag: 'DISKON 90%',
    category: 'E-Commerce',
  },
  {
    id: 'cmp_sa_promo_02',
    brand: 'Facebook Business',
    badge: 'Media Sosial & Ads',
    name: 'Promo 02 · Facebook Komunitas & Bisnis',
    title: 'Kembangkan Halaman Bisnis & Jangkau Pelanggan di Facebook',
    description: 'Hubungkan brand Anda dengan jutaan audiens aktif di Facebook Marketplace, Reels, dan Meta Business.',
    callToAction: 'Buka Facebook',
    destinationUrl: 'https://www.facebook.com/business',
    adType: 'banner',
    bannerSize: '468x60',
    pricingModel: 'cpc',
    bidRate: 0.25,
    dailyBudget: 15,
    totalBudget: 150,
    c1: '#1877F2',
    c2: '#0E4DA4',
    accent: '#BFDBFE',
    offerTag: 'BISNIS RESMI',
    category: 'Social Media',
  },
  {
    id: 'cmp_sa_promo_03',
    brand: 'Tokopedia WIB',
    badge: 'Waktu Indonesia Belanja',
    name: 'Promo 03 · Tokopedia Kejar Diskon WIB',
    title: 'Tokopedia Kejar Diskon & Bebas Ongkir Se-Indonesia',
    description: 'Temukan produk Official Store bergaransi dengan cicilan 0% dan pengiriman instan dari toko terdekat.',
    callToAction: 'Cek Tokopedia',
    destinationUrl: 'https://www.tokopedia.com',
    adType: 'display',
    bannerSize: '970x250',
    pricingModel: 'cpm',
    bidRate: 3.5,
    dailyBudget: 25,
    totalBudget: 250,
    c1: '#03AC0E',
    c2: '#007C2E',
    accent: '#D9F99D',
    offerTag: 'BEBAS ONGKIR',
    category: 'E-Commerce',
  },
  {
    id: 'cmp_sa_promo_04',
    brand: 'Lazada LazMall',
    badge: 'Elektronik & Lifestyle',
    name: 'Promo 04 · Lazada Mega Payday Sale',
    title: 'Lazada LazMall Brand Original Diskon Payday',
    description: 'Garansi 100% original di LazMall dengan voucher bonus dadakan dan pengiriman prioritas ke rumah Anda.',
    callToAction: 'Promo Lazada',
    destinationUrl: 'https://www.lazada.co.id',
    adType: 'banner',
    bannerSize: '300x250',
    pricingModel: 'cpm',
    bidRate: 2.8,
    dailyBudget: 18,
    totalBudget: 180,
    c1: '#0F146D',
    c2: '#D92B6B',
    accent: '#FDE047',
    offerTag: 'BONUS VOUCHER',
    category: 'E-Commerce',
  },
  {
    id: 'cmp_sa_promo_05',
    brand: 'Instagram Creators',
    badge: 'Konten & Reels',
    name: 'Promo 05 · Instagram Shopping & Creator',
    title: 'Temukan Tren Fashion & Katalog Toko Populer di Instagram',
    description: 'Jelajahi inspirasi produk kreatif, kolaborasi kreator lokal, dan promo eksklusif lewat Instagram Reels.',
    callToAction: 'Buka Instagram',
    destinationUrl: 'https://www.instagram.com',
    adType: 'image',
    bannerSize: '336x280',
    pricingModel: 'cpc',
    bidRate: 0.22,
    dailyBudget: 16,
    totalBudget: 160,
    c1: '#833AB4',
    c2: '#E1306C',
    accent: '#FED7AA',
    offerTag: 'TRENDING REELS',
    category: 'Social Media',
  },
  {
    id: 'cmp_sa_promo_06',
    brand: 'TikTok Shop Live',
    badge: 'Live Shopping',
    name: 'Promo 06 · TikTok Shop Live Deal',
    title: 'Klaim Voucher Live Streaming & Harga Spesial TikTok',
    description: 'Tonton siaran langsung penjual tepercaya dan dapatkan potongan harga instan selama sesi live berlangsung.',
    callToAction: 'Tonton TikTok',
    destinationUrl: 'https://www.tiktok.com',
    adType: 'banner',
    bannerSize: '320x100',
    pricingModel: 'cpm',
    bidRate: 2.9,
    dailyBudget: 15,
    totalBudget: 140,
    c1: '#0F172A',
    c2: '#BE123C',
    accent: '#5EEAD4',
    offerTag: 'LIVE VOUCHER',
    category: 'Hiburan & Belanja',
  },
  {
    id: 'cmp_sa_promo_07',
    brand: 'YouTube Premium',
    badge: 'Streaming Video',
    name: 'Promo 07 · YouTube Bebas Gangguan',
    title: 'Nonton Video & Musik Tanpa Iklan di YouTube Premium',
    description: 'Nikmati pemutaran latar belakang, unduhan offline, dan akses penuh YouTube Music di semua perangkat.',
    callToAction: 'Coba YouTube',
    destinationUrl: 'https://www.youtube.com/premium',
    adType: 'display',
    bannerSize: '728x90',
    pricingModel: 'cpm',
    bidRate: 3.1,
    dailyBudget: 20,
    totalBudget: 220,
    c1: '#B91C1C',
    c2: '#1E293B',
    accent: '#FECACA',
    offerTag: 'BEBAS IKLAN',
    category: 'Hiburan Digital',
  },
  {
    id: 'cmp_sa_promo_08',
    brand: 'Traveloka Epic Sale',
    badge: 'Tiket & Hotel',
    name: 'Promo 08 · Traveloka Liburan Hemat',
    title: 'Promo Tiket Pesawat, Kereta & Hotel Bintang 5 Traveloka',
    description: 'Rencanakan liburan keluarga atau perjalanan bisnis lebih hemat dengan kupon diskon akomodasi dan Xperience.',
    callToAction: 'Pesan Sekarang',
    destinationUrl: 'https://www.traveloka.com',
    adType: 'banner',
    bannerSize: '300x250',
    pricingModel: 'cpc',
    bidRate: 0.3,
    dailyBudget: 22,
    totalBudget: 210,
    c1: '#0194F3',
    c2: '#035AA6',
    accent: '#BAE6FD',
    offerTag: 'EPIC SALE 50%',
    category: 'Travel & Hotel',
  },
  {
    id: 'cmp_sa_promo_09',
    brand: 'Blibli Resmi',
    badge: 'Pasti Puas Pasti Ori',
    name: 'Promo 09 · Blibli Tukar Tambah Gadget',
    title: 'Beli Smartphone & Laptop Resmi Blibli Cicilan 0%',
    description: 'Tukarkan gadget lama Anda menjadi potongan harga langsung untuk produk Apple, Samsung, dan Asus resmi.',
    callToAction: 'Cek Blibli',
    destinationUrl: 'https://www.blibli.com',
    adType: 'image',
    bannerSize: '336x280',
    pricingModel: 'cpm',
    bidRate: 2.7,
    dailyBudget: 18,
    totalBudget: 180,
    c1: '#0095DA',
    c2: '#1D4ED8',
    accent: '#FEF08A',
    offerTag: '100% ORI',
    category: 'Teknologi & Gadget',
  },
  {
    id: 'cmp_sa_promo_10',
    brand: 'Canva Pro Studio',
    badge: 'Desain & Kreatif',
    name: 'Promo 10 · Canva Pro Template & AI',
    title: 'Buat Desain Poster, Presentasi & Konten Sosmed Dalam Menit',
    description: 'Akses jutaan template premium, penghapus background 1-klik, dan fitur Magic Studio dengan Canva.',
    callToAction: 'Desain di Canva',
    destinationUrl: 'https://www.canva.com',
    adType: 'native',
    bannerSize: 'responsive',
    pricingModel: 'cpc',
    bidRate: 0.28,
    dailyBudget: 15,
    totalBudget: 150,
    c1: '#5B21B6',
    c2: '#0D9488',
    accent: '#A7F3D0',
    offerTag: 'GRATIS COBA',
    category: 'SaaS & Desain',
  },
  {
    id: 'cmp_sa_promo_11',
    brand: 'Hostinger Cloud',
    badge: 'Web Hosting Cepat',
    name: 'Promo 11 · Hostinger Web & Domain Murah',
    title: 'Hosting WordPress & Blog Super Cepat Mulai Rp 24rb/bln',
    description: 'Bangun website Blogger, toko online, atau portofolio profesional lengkap dengan SSL gratis dan uptime 99.9%.',
    callToAction: 'Pilih Hosting',
    destinationUrl: 'https://www.hostinger.co.id',
    adType: 'native',
    bannerSize: 'responsive',
    pricingModel: 'cpm',
    bidRate: 3.4,
    dailyBudget: 25,
    totalBudget: 250,
    c1: '#4C1D95',
    c2: '#6D28D9',
    accent: '#DDD6FE',
    offerTag: 'GRATIS DOMAIN',
    category: 'Teknologi & SaaS',
  },
  {
    id: 'cmp_sa_promo_12',
    brand: 'Sociolla Beauty',
    badge: 'Skincare & Kosmetik',
    name: 'Promo 12 · Sociolla Skincare BPOM Resmi',
    title: 'Promo Skincare & Makeup Resmi BPOM Diskon hingga 60%',
    description: 'Belanja merek kecantikan favorit dengan jaminan keaslian BPOM, review jujur, dan hadiah gratis tiap pembelian.',
    callToAction: 'Lihat Sociolla',
    destinationUrl: 'https://www.sociolla.com',
    adType: 'banner',
    bannerSize: '320x50',
    pricingModel: 'cpc',
    bidRate: 0.2,
    dailyBudget: 14,
    totalBudget: 140,
    c1: '#DB2777',
    c2: '#9D174D',
    accent: '#FBCFE8',
    offerTag: '100% BPOM',
    category: 'Kesehatan & Kecantikan',
  },
  {
    id: 'cmp_sa_promo_13',
    brand: 'Bibit Investasi',
    badge: 'Diawasi OJK',
    name: 'Promo 13 · Bibit Reksa Dana & SBN',
    title: 'Mulai Nabung Reksa Dana, Obligasi FR & Saham di Bibit',
    description: 'Investasi mudah untuk pemula mulai Rp 10.000 dengan teknologi Robo Advisor dan pencairan instan.',
    callToAction: 'Mulai Investasi',
    destinationUrl: 'https://bibit.id',
    adType: 'native',
    bannerSize: 'responsive',
    pricingModel: 'cpc',
    bidRate: 0.35,
    dailyBudget: 20,
    totalBudget: 200,
    c1: '#059669',
    c2: '#065F46',
    accent: '#A7F3D0',
    offerTag: 'AMAN OJK',
    category: 'Keuangan & Bisnis',
  },
  {
    id: 'cmp_sa_promo_14',
    brand: 'Bukalapak Grosir',
    badge: 'Mitra UMKM',
    name: 'Promo 14 · Bukalapak Belanja & Mitra',
    title: 'Stok Barang Warung & Pembayaran Digital Untung di Bukalapak',
    description: 'Harga grosir kompetitif, transaksi pulsa & tagihan cepat, serta beragam promo cashback mingguan.',
    callToAction: 'Buka Bukalapak',
    destinationUrl: 'https://www.bukalapak.com',
    adType: 'banner',
    bannerSize: '160x600',
    pricingModel: 'cpm',
    bidRate: 2.4,
    dailyBudget: 15,
    totalBudget: 150,
    c1: '#E11D48',
    c2: '#881337',
    accent: '#FECDD3',
    offerTag: 'HARGA GROSIR',
    category: 'UMKM & E-Commerce',
  },
  {
    id: 'cmp_sa_promo_15',
    brand: 'Ruangguru Belajar',
    badge: 'Edukasi Online',
    name: 'Promo 15 · Ruangguru Bimbel Interaktif',
    title: 'Persiapan UTBK SNBT & Pelajaran Sekolah Lebih Seru di Ruangguru',
    description: 'Video belajar animasi, ribuan latihan soal pembahasan lengkap, serta live teaching bersama Master Teacher.',
    callToAction: 'Belajar Gratis',
    destinationUrl: 'https://www.ruangguru.com',
    adType: 'text',
    bannerSize: 'responsive',
    pricingModel: 'cpc',
    bidRate: 0.24,
    dailyBudget: 15,
    totalBudget: 150,
    c1: '#0284C7',
    c2: '#0EA5E9',
    accent: '#E0F2FE',
    offerTag: 'BIMBEL #1',
    category: 'Edukasi',
  },
  {
    id: 'cmp_sa_promo_16',
    brand: 'Zalora Fashion',
    badge: 'Apparel & Sneakers',
    name: 'Promo 16 · Zalora Brand Fashion Resmi',
    title: 'Koleksi Sneakers, Jam Tangan & Fashion Branded di Zalora',
    description: 'Nikmati potongan ekstra pelanggan baru dan fasilitas pengembalian barang 30 hari gratis tanpa ribet.',
    callToAction: 'Cek Koleksi',
    destinationUrl: 'https://www.zalora.co.id',
    adType: 'sponsored_link',
    bannerSize: 'responsive',
    pricingModel: 'cpc',
    bidRate: 0.26,
    dailyBudget: 15,
    totalBudget: 150,
    c1: '#0F172A',
    c2: '#334155',
    accent: '#FDE68A',
    offerTag: 'NEW ARRIVAL',
    category: 'Fashion',
  },
  {
    id: 'cmp_sa_promo_17',
    brand: 'GoPay Indonesia',
    badge: 'Dompet Digital',
    name: 'Promo 17 · GoPay Transfer Gratis & QRIS',
    title: 'Transfer Antar Bank Gratis & Cashback Jajan QRIS Pakai GoPay',
    description: 'Bayar tagihan listrik, beli pulsa, top up game, dan bayar di jutaan merchant dengan aman pakai GoPay.',
    callToAction: 'Pakai GoPay',
    destinationUrl: 'https://gopay.co.id',
    adType: 'interstitial',
    bannerSize: '336x280',
    pricingModel: 'cpm',
    bidRate: 3.6,
    dailyBudget: 25,
    totalBudget: 250,
    c1: '#0284C7',
    c2: '#00AED6',
    accent: '#BAE6FD',
    offerTag: 'GRATIS ADMIN',
    category: 'Fintech',
  },
  {
    id: 'cmp_sa_promo_18',
    brand: 'Niagahoster ID',
    badge: 'Domain & Website',
    name: 'Promo 18 · Niagahoster Domain .ID & Cloud',
    title: 'Amankan Nama Domain .COM & .ID Bisnismu di Niagahoster',
    description: 'Layanan hosting lokal server Indonesia berkecepatan tinggi dengan dukungan bantuan teknis 24/7 berbahasa Indonesia.',
    callToAction: 'Cek Domain',
    destinationUrl: 'https://www.niagahoster.co.id',
    adType: 'interstitial',
    bannerSize: '300x250',
    pricingModel: 'cpm',
    bidRate: 3.1,
    dailyBudget: 20,
    totalBudget: 200,
    c1: '#1D4ED8',
    c2: '#0F172A',
    accent: '#93C5FD',
    offerTag: 'SERVER LOKAL',
    category: 'Teknologi & SaaS',
  },
  {
    id: 'cmp_sa_promo_19',
    brand: 'LinkedIn Career',
    badge: 'Video Showcase · Karier',
    name: 'Promo 19 · LinkedIn Jaringan Profesional',
    title: 'Bangun Profil Karier & Temukan Lowongan Kerja Impian di LinkedIn',
    description: 'Terhubung dengan perusahaan global, pelajari keahlian baru di LinkedIn Learning, dan perluas jejaring bisnis Anda.',
    callToAction: 'Buka LinkedIn',
    destinationUrl: 'https://www.linkedin.com',
    adType: 'video',
    bannerSize: 'responsive',
    pricingModel: 'cpm',
    bidRate: 4.0,
    dailyBudget: 30,
    totalBudget: 300,
    c1: '#0A66C2',
    c2: '#004182',
    accent: '#DBEAFE',
    offerTag: 'VIDEO PROMO',
    category: 'Karier & Bisnis',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
  },
  {
    id: 'cmp_sa_promo_20',
    brand: 'WhatsApp Business',
    badge: 'Video Showcase · UMKM',
    name: 'Promo 20 · WhatsApp Business Katalog Otomatis',
    title: 'Kelola Chat Pelanggan & Katalog Produk Praktis di WhatsApp Business',
    description: 'Tingkatkan kepercayaan pembeli dengan profil bisnis resmi, balasan cepat otomatis, dan label pesanan rapi.',
    callToAction: 'Unduh WA Bisnis',
    destinationUrl: 'https://www.whatsapp.com/business',
    adType: 'video',
    bannerSize: 'responsive',
    pricingModel: 'cpm',
    bidRate: 4.2,
    dailyBudget: 30,
    totalBudget: 300,
    c1: '#15803D',
    c2: '#047857',
    accent: '#BBF7D0',
    offerTag: 'VIDEO BISNIS',
    category: 'Aplikasi Bisnis',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoy.mp4',
  },
];

export function buildSuperAdmin20Campaigns(
  advertiserId = SUPER_ADMIN_DEFAULT_UID,
  nowIso = new Date().toISOString()
): AdCampaign[] {
  const startDate = nowIso.slice(0, 10);
  return PROMO_SPECS.map((spec) => ({
    id: spec.id,
    advertiserId,
    name: spec.name,
    campaignObjective: spec.pricingModel === 'cpc' ? 'traffic' : 'awareness',
    adType: spec.adType,
    bannerSize: spec.bannerSize,
    title: spec.title,
    description: spec.description,
    callToAction: spec.callToAction,
    destinationUrl: spec.destinationUrl,
    imageUrl: buildPromoBannerSvgDataUri(spec),
    ...(spec.videoUrl ? { videoUrl: spec.videoUrl } : {}),
    pricingModel: spec.pricingModel,
    biddingStrategy: 'manual_cpc',
    bidRate: spec.bidRate,
    dailyBudget: spec.dailyBudget,
    totalBudget: spec.totalBudget,
    spentBudget: 0,
    impressions: 0,
    validClicks: 0,
    conversions: 0,
    startDate,
    cpcLastUpdatedAt: nowIso,
    geoTargetingMode: 'all',
    geoTargetCountries: [],
    targetDevices: ['desktop', 'mobile', 'tablet'],
    targetCategories: [spec.category],
    adSchedule: '24/7',
    priorityWeight: 1,
    qualityScore: 100,
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  }));
}
