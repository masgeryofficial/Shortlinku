# Shortlinku — Digital Advertising & Link Monetization Network

Platform **Digital Advertising Network** full-stack terintegrasi yang menyatukan ekosistem **Publisher Platform** (monetisasi website dengan unit iklan & short link) dan **Advertiser Platform** (manajemen kampanye iklan multi-format, real-time auction, analitik, dan konversi) dalam satu database serta **Master Admin Control Center**.

## Arsitektur & Teknologi
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite, Recharts, Lucide Icons, QRCode.react
- **Backend & Real-Time**: Node.js + Express (`server.ts` & `server/adNetworkExtension.ts`), WebSocket (`ws` pada `/ws`), Ad Serving Engine (`/api/ads/serve`, `/sdk/adnetwork.js`), REST API v1, dan Automated Email Alerts (`nodemailer` / custom SMTP + Ethereal fallback)
- **Database & Auth**: Firebase Authentication (Google Sign-In & Email/Password, 2FA, Login History, Device Management) + Cloud Firestore (`firestore.rules`)

## Ekosistem & Fitur Utama

### 1. Website Publik, Portal Edukasi & SEO
- Halaman publik lengkap: Beranda (`/`), Tentang Kami (`/about`), Solusi Publisher (`/publisher`), Solusi Advertiser (`/advertiser`), Harga & Paket (`/pricing`), Cara Kerja (`/how-it-works`), Fitur (`/features`), Dokumentasi API (`/docs`), Pusat Bantuan (`/help`), Portal Artikel (`/articles`), Kontak (`/contact`), Syarat Layanan (`/terms`), dan Kebijakan Privasi (`/privacy`).
- Multi-bahasa, mode Terang/Gelap (*Light & Dark Mode*), serta dukungan **Multi-Currency Real-Time** (`USD`, `IDR`, `EUR`, `GBP`, `SGD`).
- Pengaturan SEO dinamis (`robots.txt`, `sitemap.xml`, OpenGraph, Twitter Card, Schema.org).

### 2. Publisher Platform (`/dashboard/*`)
- **Publisher Ad Units & Ad Code Generator**: Buat dan kelola unit iklan multi-format (*Display Banner, Responsive Banner, In-Article, In-Feed, Native, Sticky, Anchor, Multiplex, Interstitial, Video, Mobile*) dan multi-ukuran (`300x250`, `336x280`, `728x90`, `970x250`, `320x50`, `320x100`, `Responsive`) dengan cuplikan kode JavaScript otomatis serta pelacakan RPM, Fill Rate, Valid Impressions, CTR, CPC, dan CPM.
- **Website Management**: Tambah, edit, hapus, dan ajukan review ulang banyak website dengan verifikasi kepemilikan (Meta Tag, DNS TXT, HTML File, JS SDK, API).
- **URL Shortener, Smart Redirect & Direct Link System**: Custom slug, proteksi password (`bcryptjs`), kedaluwarsa link, geo/device targeting rules, QR code, Direct Redirect & Monetized Interstitial.
- **Revenue, Auto-Payout, Pajak & Banding Trafik**: Laporan harian/mingguan/bulanan dengan ekspor CSV/Excel/PDF, pengaturan Pajak (`Tax ID` & Negara), Auto-Payout, riwayat pembayaran, program referral, dan pengajuan banding invalid traffic.
- **Ad Slots (BYO)** (`/dashboard/adsense-settings`), Verifikasi Identitas (KYC), Paket Premium, Support Live Chat & CSAT, serta Pengaturan Akun 3 tab (Umum, Ubah Kata Sandi, Autentikasi 2FA & Perangkat).

### 3. Advertiser Platform (`/advertiser/dashboard/*`)
- **Campaign Manager & Multi-Device Ad Preview**: Pembuatan dan kloning (A/B test) kampanye iklan dengan objektif (`traffic`, `awareness`, `conversions`, `leads`), model harga (`CPM`, `CPC`, `vCPM`, `CPA`, `Fixed`), strategi bidding (`Manual CPC` / `Auto-Optimize for Conversions`), jadwal tayang, pembatasan perangkat/OS/browser/kategori/bahasa, Geo-Targeting (Include/Exclude negara), dan pratinjau real-time mode Desktop / Mobile / Responsive.
- **Analitik & Grafik Recharts + Heatmap**: Visualisasi impresi, klik, CTR, konversi, spend per kampanye, heatmap mingguan, serta ekspor laporan CSV/Excel/PDF dan impor kampanye massal via CSV.
- **Conversion Tracking Pixel**: Generator pixel pelacakan pasca-klik unik per pengiklan dan pemantauan nilai konversi.
- **Billing, Quick Top Up, Promo Credit, Ledger & Refund**: Top up instan & konfirmasi transfer bank/e-wallet, saldo kredit promo, pengajuan refund sisa saldo, ambang peringatan saldo rendah otomatis via email (`Low Balance Threshold`), Activity Log, dan Buku Besar Wallet Ledger.
- **Live Chat Support, Paket Premium & Dual-Role Workspace Switcher**: Pengalihan mulus antar dasbor Publisher dan Advertiser untuk akun `both`.

### 4. Master Admin Control Center (`/admin`)
- **8-Role RBAC Matrix**: `super_admin`, `finance_admin`, `publisher_manager`, `advertiser_manager`, `campaign_reviewer`, `support_admin`, `technical_admin`, dan `analyst` dengan kontrol sub-role serta matriks izin yang dapat dikonfigurasi.
- **Finance, Wallet Ledger & Refund Control**: Ringkasan margin profit platform, antrean persetujuan refund advertiser, pemberian kredit promo, dan ekspor buku besar immutable.
- **Moderasi Kampanye, Domain & Fraud Shield**: Skor kualitas & bobot prioritas lelang kampanye, alasan penolakan terstruktur untuk kampanye maupun website, monitor unit iklan, peringatan fraud real-time via WebSocket, dan review banding invalid traffic.
- **Support Desk & Live Chat Admin**: Pengelolaan prioritas tiket, penugasan admin (*assignee*), catatan internal tersembunyi, rating CSAT, dan balasan live chat real-time.
- **Pengaturan Ekonomi & Infrastruktur**: Minimum deposit, platform fee, kurs mata uang global, CPM/CPC floor, frequency cap, kategori website yang diizinkan, CRUD paket Premium, log Webhook, pesan kontak publik, SEO, Theme Editor, dan Audit Logs.

## Instalasi & Menjalankan Secara Lokal
1. Instal dependensi:
   ```bash
   npm install
   ```
2. Pastikan konfigurasi Firebase tersedia di `firebase-applet-config.json` dan aturan keamanan Firestore di-deploy dari `firestore.rules`.
3. Jalankan server full-stack (Express + Vite + WebSocket di port `3000`):
   ```bash
   npm run dev
   ```
4. Build & jalankan produksi:
   ```bash
   npm run build
   npm start
   ```

## Catatan Keamanan & Layanan Eksternal
- **Email/Password & Google OAuth**: Aktifkan provider *Email/Password* dan *Google* pada Firebase Authentication Console sesuai kebutuhan lingkungan produksi.
- **Automated Email Alerts**: Platform menyiapkan koneksi SMTP secara otomatis (*zero-config auto-SMTP*) untuk pengiriman notifikasi peringatan saldo dan sistem tanpa perlu mengisi secret SMTP secara manual.
- **Firestore Security Rules**: Selalu tinjau `firestore.rules` dan sesuaikan pembatasan akses sesuai kebijakan organisasi sebelum digunakan secara luas.
