import { HelpArticle, HelpArticleCategory } from '../types';
import imgTutorial from '../assets/images/help_tutorial_shortlink_1794669276566.jpg';
import imgTutorialAlt from '../assets/images/help_cat_tutorial_alt_1794903506631.jpg';
import imgPelatihan from '../assets/images/help_pelatihan_monetisasi_1794669269034.jpg';
import imgPelatihanAlt from '../assets/images/help_cat_pelatihan_alt_1794903506714.jpg';
import imgPublisher from '../assets/images/help_panduan_publisher_1794669269476.jpg';
import imgPublisherAlt from '../assets/images/help_cat_publisher_alt_1794903507837.jpg';
import imgAdvertiser from '../assets/images/help_panduan_advertiser_1794669279423.jpg';
import imgAdvertiserAlt from '../assets/images/help_cat_advertiser_alt_1794903507330.jpg';
import imgKeamanan from '../assets/images/help_keamanan_pembayaran_1794669269453.jpg';
import imgKeamananAlt from '../assets/images/help_cat_keamanan_alt_1794903507405.jpg';
import imgRouting from '../assets/images/hero_shortlinku_routing_1794508517102.jpg';
import imgWorkspace from '../assets/images/publisher_analytics_workspace_1794508516068.jpg';

export const HELP_CATEGORIES: {
  id: HelpArticleCategory;
  label: HelpArticleCategory;
  description: string;
  audience: string;
}[] = [
  {
    id: 'Tutorial',
    label: 'Tutorial',
    description: 'Langkah praktis memperpendek URL, mengatur custom slug, QR Code, dan Smart Redirect.',
    audience: 'Pengunjung & Publisher',
  },
  {
    id: 'Pelatihan',
    label: 'Pelatihan',
    description: 'Materi pelatihan optimasi trafik, Direct Link 15 detik, SEO sosial, dan peningkatan CPM.',
    audience: 'Publisher',
  },
  {
    id: 'Panduan Publisher',
    label: 'Panduan Publisher',
    description: 'Panduan verifikasi domain website, integrasi JS SDK AdNetwork, dan unit iklan responsif.',
    audience: 'Publisher',
  },
  {
    id: 'Panduan Advertiser',
    label: 'Panduan Advertiser',
    description: 'Cara membuat kampanye banner/native, targeting geo/perangkat, pixel konversi, dan top up.',
    audience: 'Advertiser',
  },
  {
    id: 'Panduan Keamanan & Pembayaran',
    label: 'Panduan Keamanan & Pembayaran',
    description: 'Keamanan tautan pengunjung, verifikasi KYC identitas, pajak, serta jadwal pencairan dana.',
    audience: 'Semua Pengguna',
  },
];

export const HELP_GALLERY_CHOICES: { label: string; category: HelpArticleCategory; url: string }[] = [
  { label: 'Workspace & Analitik Shortlink', category: 'Tutorial', url: imgTutorial },
  { label: 'Panduan Custom Slug & QR Code', category: 'Tutorial', url: imgTutorialAlt },
  { label: 'Pelatihan Digital & Monetisasi', category: 'Pelatihan', url: imgPelatihan },
  { label: 'Strategi Optimasi Trafik Organik', category: 'Pelatihan', url: imgPelatihanAlt },
  { label: 'Studio Pengelolaan Website Publisher', category: 'Panduan Publisher', url: imgPublisher },
  { label: 'Integrasi Ad Unit & Verifikasi Domain', category: 'Panduan Publisher', url: imgPublisherAlt },
  { label: 'Strategi Kampanye Iklan Advertiser', category: 'Panduan Advertiser', url: imgAdvertiser },
  { label: 'Manajemen Anggaran & Conversion Pixel', category: 'Panduan Advertiser', url: imgAdvertiserAlt },
  { label: 'Keamanan Akun & Pembayaran Terverifikasi', category: 'Panduan Keamanan & Pembayaran', url: imgKeamanan },
  { label: 'Perlindungan Anti-Fraud & Pencairan KYC', category: 'Panduan Keamanan & Pembayaran', url: imgKeamananAlt },
];

interface TopicSpec {
  title: string;
  focus: string;
  audience: 'Semua' | 'Pengunjung' | 'Publisher' | 'Advertiser';
  readMinutes: number;
}

const TUTORIAL_SPECS: TopicSpec[] = [
  { title: 'Tutorial Lengkap Memperpendek Tautan, Custom Slug, dan QR Code di Shortlinku', focus: 'pembuatan URL pendek, pengaturan alias kustom, serta pengunduhan QR Code siap cetak', audience: 'Semua', readMinutes: 4 },
  { title: 'Cara Memilih Mode Monetized Link vs Direct Redirect Saat Membuat Tautan', focus: 'perbedaan alur pengalihan langsung dan halaman monetisasi artikel 15 detik', audience: 'Publisher', readMinutes: 4 },
  { title: 'Tutorial Mengatur Smart Redirect Berdasarkan Negara dan Jenis Perangkat', focus: 'aturan tujuan berbeda untuk pengunjung desktop, Android, iOS, serta kode negara spesifik', audience: 'Publisher', readMinutes: 5 },
  { title: 'Panduan Cepat Menambahkan Password Proteksi pada Short Link Pribadi', focus: 'pengamanan tautan unduhan atau dokumen rahasia memakai kata sandi akses', audience: 'Semua', readMinutes: 3 },
  { title: 'Cara Menentukan Tanggal Kedaluwarsa Tautan Promo dan Event Terbatas', focus: 'penjadwalan batas waktu aktif link agar otomatis nonaktif setelah periode kampanye berakhir', audience: 'Semua', readMinutes: 3 },
  { title: 'Tutorial Mengunduh dan Mencetak QR Code Resolusi Tinggi dari Dashboard', focus: 'pemanfaatan QR Code SVG pada brosur, kemasan UMKM, banner acara, dan kartu nama', audience: 'Semua', readMinutes: 4 },
  { title: 'Cara Mengedit URL Tujuan pada Short Link yang Sudah Disebarkan', focus: 'pembaruan tautan destinasi tanpa perlu mengganti slug pendek yang sudah dibagikan', audience: 'Publisher', readMinutes: 4 },
  { title: 'Tutorial Membuat Banyak Short Link Sekaligus Menggunakan REST API v1', focus: 'otomasi pembuatan tautan massal via endpoint /api/v1/shorten menggunakan x-api-key', audience: 'Publisher', readMinutes: 6 },
  { title: 'Cara Menggunakan Pengelola My Links untuk Mencari, Memfilter, dan Mengarsipkan Link', focus: 'pengelompokan tautan aktif, tautan dijeda, serta penyaringan klik tertinggi', audience: 'Publisher', readMinutes: 4 },
  { title: 'Tutorial Menghubungkan Shortlinku pada Bio Instagram, TikTok, dan YouTube', focus: 'praktik menyematkan tautan ringkas yang ramah klik pada profil media sosial kreator', audience: 'Publisher', readMinutes: 4 },
  { title: 'Cara Membaca Grafik Klik Valid vs Invalid pada Ringkasan Dashboard', focus: 'pemahaman rasio trafik manusia asli dibandingkan trafik bot atau klik berulang', audience: 'Publisher', readMinutes: 5 },
  { title: 'Tutorial Mengekspor Laporan Klik dan Penghasilan ke Format CSV dan JSON', focus: 'pengunduhan data statistik link untuk keperluan audit internal dan rekap akuntansi', audience: 'Publisher', readMinutes: 4 },
  { title: 'Cara Menggunakan Direct Link pada Tombol Unduhan Blog dan Portal Berita', focus: 'pemasangan tautan langsung ke halaman sumber daya tanpa merusak tata letak artikel', audience: 'Publisher', readMinutes: 5 },
  { title: 'Tutorial Mengaktifkan dan Menonaktifkan Mode Gelap (Dark Mode) di Workspace', focus: 'penyesuaian kenyamanan visual antarmuka desktop maupun smartphone pada kondisi minim cahaya', audience: 'Semua', readMinutes: 3 },
  { title: 'Cara Mengganti Mata Uang Tampilan Dashboard (IDR, USD, EUR, GBP, SGD)', focus: 'konversi otomatis estimasi penghasilan dan anggaran kampanye sesuai mata uang pilihan', audience: 'Semua', readMinutes: 3 },
  { title: 'Tutorial Mengubah Bahasa Antarmuka Platform Melalui Menu Bahasa Global', focus: 'penerjemahan antarmuka otomatis untuk tim operasional multibahasa', audience: 'Semua', readMinutes: 3 },
  { title: 'Cara Menyalin Slug Tautan dengan Cepat di Perangkat Android dan iPhone', focus: 'penggunaan tombol salin satu sentuhan dan navigasi bawah mobile SHORTLINKU', audience: 'Semua', readMinutes: 3 },
  { title: 'Tutorial Menguji Redirect Tautan Sebelum Dipublikasikan ke Audiens Luas', focus: 'simulasi pembukaan tautan pada tab penyamaran untuk memastikan tujuan terbuka sempurna', audience: 'Publisher', readMinutes: 4 },
  { title: 'Cara Memantau Sumber Referrer Klik (WhatsApp, Telegram, Facebook, Google)', focus: 'pelacakan asal saluran pengunjung paling produktif melalui widget Traffic Sources', audience: 'Publisher', readMinutes: 5 },
  { title: 'Tutorial Membuat Tautan Pendek untuk Distribusi E-Book dan Materi Kuliah', focus: 'pengelolaan link materi digital dengan pelacakan jumlah pengakses harian', audience: 'Pengunjung', readMinutes: 4 },
  { title: 'Cara Menangani Tautan yang Mengalami Peringatan URL Tidak Aman', focus: 'kriteria domain aman https:// dan langkah pengecekan sebelum memperpendek URL', audience: 'Semua', readMinutes: 4 },
  { title: 'Tutorial Menggunakan Kode Referral untuk Mengundang Rekan Publisher Baru', focus: 'pengambilan tautan ajakan dan pemantauan komisi seumur hidup dari aktivitas referral', audience: 'Publisher', readMinutes: 4 },
  { title: 'Cara Memeriksa Notifikasi Sistem Real-Time Melalui WebSocket Dashboard', focus: 'penerimaan pembaruan instan saat ada klik masuk, kampanye disetujui, atau payout cair', audience: 'Semua', readMinutes: 4 },
  { title: 'Tutorial Mengatur Profil Publik, Nama Tampilan, dan Foto Avatar Akun', focus: 'pembaruan identitas akun serta pengecekan status Badge Terverifikasi', audience: 'Semua', readMinutes: 3 },
  { title: 'Cara Beralih Antar Mode Publisher dan Advertiser dalam Satu Akun (Role Both)', focus: 'penggunaan tombol Switch Workspace tanpa harus logout dan login ulang', audience: 'Semua', readMinutes: 3 },
  { title: 'Tutorial Mengajukan Tiket Bantuan Teknis Melalui Support Center Live Chat', focus: 'pelaporan kendala link, pembayaran, atau integrasi langsung ke tim admin', audience: 'Semua', readMinutes: 4 },
  { title: 'Cara Mengelola API Key dan API Secret dengan Prinsip Keamanan Terbaik', focus: 'pembuatan kunci baru, pembatasan akses server-side, dan pencabutan kunci lama', audience: 'Publisher', readMinutes: 5 },
  { title: 'Tutorial Menggunakan Shortlinku untuk Kampanye Diskon Toko Online UMKM', focus: 'pembuatan tautan produk spesifik per saluran promosi untuk mengukur efektivitas katalog', audience: 'Advertiser', readMinutes: 4 },
  { title: 'Cara Memulihkan Akses Akun Menggunakan Fitur Lupa Password Email', focus: 'prosedur reset kata sandi resmi dan pembaruan keamanan setelah berhasil masuk kembali', audience: 'Semua', readMinutes: 3 },
  { title: 'Tutorial Membaca Artikel Bantuan 15 Detik Saat Mengakses Halaman Monetized', focus: 'panduan bagi pengunjung agar proses hitung mundur verifikasi berjalan lancar menuju URL tujuan', audience: 'Pengunjung', readMinutes: 3 },
];

const PELATIHAN_SPECS: TopicSpec[] = [
  { title: 'Pelatihan Strategi Monetisasi Direct Link & Optimasi Penghasilan CPM Publisher', focus: 'pemahaman struktur tarif CPM negara, kualitas trafik manusia, dan penempatan Direct Link', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Membangun Trafik Organik dari Artikel Blog Teknologi & Tutorial', focus: 'penulisan judul pencari solusi yang menghasilkan klik konsisten jangka panjang', audience: 'Publisher', readMinutes: 6 },
  { title: 'Pelatihan Optimasi CTR Iklan Banner tanpa Mengganggu Kenyamanan Pembaca', focus: 'penempatan unit iklan 300x250 dan in-article pada titik perhatian alami pengguna', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Menargetkan Negara CPM Tinggi (US, UK, CA, AU, SG) secara Alami', focus: 'strategi konten berbahasa Inggris dan topik global guna menaikkan rata-rata RPM', audience: 'Publisher', readMinutes: 6 },
  { title: 'Pelatihan Distribusi Tautan Efektif di Grup Telegram dan Saluran WhatsApp', focus: 'etika berbagi tautan informatif agar menghasilkan klik valid tinggi dan minim rasio pentalan', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Monetisasi Deskripsi Video YouTube dan Podcast dengan Shortlinku', focus: 'penyusunan call-to-action di kolom deskripsi dan komentar tersemat untuk mengonversi penonton', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Analisis Page RPM, eCPM, dan eCPC untuk Mengukur Efisiensi Situs', focus: 'membaca hubungan antar metrik tayangan, klik valid, dan pendapatan bersih per seribu halaman', audience: 'Publisher', readMinutes: 6 },
  { title: 'Pelatihan Menghindari Praktik Traffic Tidak Valid yang Menurunkan Quality Score', focus: 'pencegahan self-click, ajakan klik palsu, dan penggunaan sumber autosurf terlarang', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan A/B Testing Penempatan Link Pendek vs Direct Link di Landing Page', focus: 'membandingkan hasil klik dan tingkat penyelesaian timer pengunjung antar variasi format', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Mengelola Portofolio Multi-Website untuk Pendapatan Berkelanjutan', focus: 'diversifikasi topik situs seperti berita, edukasi, resep, dan ulasan gadget', audience: 'Publisher', readMinutes: 6 },
  { title: 'Pelatihan Copywriting Call-to-Action yang Meningkatkan Rasio Klik Alami', focus: 'pemilihan kata pengantar tautan yang jelas, jujur, dan mengundang rasa ingin tahu', audience: 'Publisher', readMinutes: 4 },
  { title: 'Pelatihan Membaca Tren Trafik Harian dan Penyesuaian Jadwal Publikasi Konten', focus: 'memanfaatkan grafik 7 hari terakhir untuk menentukan jam terbaik mengunggah artikel baru', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Integrasi Konten Evergreen dengan Tautan Terkelola Shortlinku', focus: 'menjaga relevansi tautan tujuan pada artikel tahunan agar terus menghasilkan komisi', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Optimalisasi Tampilan Mobile Website guna Meningkatkan Fill Rate Iklan', focus: 'perbaikan kecepatan muat halaman smartphone dan ukuran unit iklan mobile 320x100', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Pengelolaan Komunitas Kreator untuk Pertumbuhan Pendapatan Referral', focus: 'cara mengedukasi sesama pemilik blog melalui panduan resmi sehingga referral aktif rutin', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Membaca Perbandingan Performa Desktop vs Mobile di Panel Analitik', focus: 'penyesuaian ukuran materi serta posisi tombol berdasarkan mayoritas perangkat pengunjung', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Strategi Musiman: Memanfaatkan Momen Ramadan, Lebaran, dan Akhir Tahun', focus: 'persiapan topik belanja, promo, dan panduan liburan saat belanja iklan pengiklan meningkat', audience: 'Publisher', readMinutes: 6 },
  { title: 'Pelatihan Memahami Peran Frequency Capping dalam Menjaga Pengalaman Pengunjung', focus: 'mengapa pembatasan penayangan per jam justru meningkatkan kualitas konversi jangka panjang', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Audit Kualitas Tautan Keluar Sebelum Dikonversi Menjadi Monetized Link', focus: 'memastikan halaman tujuan tidak rusak (404), cepat diakses, dan bebas pop-up berbahaya', audience: 'Publisher', readMinutes: 4 },
  { title: 'Pelatihan Merancang Funnel Konten Edukasi Menuju Halaman Unduhan Terukur', focus: 'menata alur baca yang informatif sehingga pengunjung menghargai proses pengalihan 15 detik', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Memaksimalkan Iklan Native dan In-Feed untuk Situs Portal Berita', focus: 'menyelaraskan format iklan dengan daftar artikel agar terlihat natural dan tidak mengganggu', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Penggunaan Data Negara Teratas untuk Menentukan Topik Bahasa Kedua', focus: 'mengidentifikasi negara pengunjung tersembunyi dari log analitik lalu membuat artikel khusus', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Meningkatkan Retensi Pengunjung Ulang pada Blog Tutorial Indonesia', focus: 'membangun daftar bacaan berseri dan navigasi antar-artikel yang rapi', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Etika Monetisasi Konten Edukasi dan Sumber Daya Terbuka', focus: 'menjaga transparansi kepada audiens tentang penggunaan tautan bersponsor untuk mendukung kreator', audience: 'Publisher', readMinutes: 4 },
  { title: 'Pelatihan Menggabungkan Google Analytics Eksternal dengan Statistik Shortlinku', focus: 'mencocokkan metrik sesi pengunjung halaman dengan tayangan unit iklan adnetwork', audience: 'Publisher', readMinutes: 6 },
  { title: 'Pelatihan Manajemen Arus Kas Publisher dan Perencanaan Penarikan Berkala', focus: 'mengatur jadwal klaim saldo agar sesuai siklus tanggal 1 dan 15 tanpa kendala rekening', audience: 'Publisher', readMinutes: 4 },
  { title: 'Pelatihan Memahami Perbedaan Model Pricing CPC, CPM, dan vCPM dari Sisi Publisher', focus: 'dampak jenis kampanye yang menang lelang terhadap estimasi penghasilan setiap slot', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Pemanfaatan Program Premium Membership untuk Skala Trafik Tinggi', focus: 'evaluasi keuntungan peningkatan rasio bagi hasil serta prioritas layanan untuk publisher besar', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Penulisan Review Produk Gadget & Elektronik dengan Direct Link Terstruktur', focus: 'menyusun tabel spesifikasi, kelebihan, kekurangan, serta tautan rujukan resmi', audience: 'Publisher', readMinutes: 5 },
  { title: 'Pelatihan Menyusun Laporan Evaluasi Bulanan Publisher dari Data Ekspor Platform', focus: 'mengukur pertumbuhan klik valid, CTR, dan total penghasilan antar kuartal', audience: 'Publisher', readMinutes: 5 },
];

const PUBLISHER_SPECS: TopicSpec[] = [
  { title: 'Panduan Publisher: Verifikasi Domain Website, Integrasi JS SDK, dan Google AdSense', focus: 'pendaftaran domain, pembuktian kepemilikan via Meta Tag atau DNS TXT, serta pemasangan SDK', audience: 'Publisher', readMinutes: 6 },
  { title: 'Cara Mendaftarkan Website Eksternal Baru di Menu My Websites Publisher', focus: 'pengisian nama situs, domain bersih tanpa path, dan pemilihan kategori konten website', audience: 'Publisher', readMinutes: 4 },
  { title: 'Panduan Verifikasi Kepemilikan Domain Menggunakan Meta Tag HTML', focus: 'penempatan tag meta verifikasi di dalam elemen <head> beranda situs Anda', audience: 'Publisher', readMinutes: 4 },
  { title: 'Panduan Verifikasi Domain Menggunakan DNS TXT Record pada Cloudflare & cPanel', focus: 'penambahan record TXT di panel DNS registrar hingga proses propagasi terbaca sistem', audience: 'Publisher', readMinutes: 5 },
  { title: 'Cara Verifikasi Domain via Unggah File HTML ke Root Direktori Hosting', focus: 'mengunduh file shortlinku-verify dan menempatkannya di folder public_html website', audience: 'Publisher', readMinutes: 4 },
  { title: 'Panduan Membuat Ad Unit Baru dan Memilih 11 Format Iklan yang Tersedia', focus: 'perbedaan Display Banner, In-Article, Native, Sticky, Anchor, Multiplex, Video, dan Mobile Ads', audience: 'Publisher', readMinutes: 6 },
  { title: 'Cara Memilih Ukuran Ad Unit Optimal (300x250, 728x90, 320x100, Responsive)', focus: 'penyesuaian dimensi slot agar kampanye pengiklan dapat terisi maksimal di desktop dan HP', audience: 'Publisher', readMinutes: 5 },
  { title: 'Panduan Memasang Kode Embed JavaScript AdNetwork SDK di Website HTML & WordPress', focus: 'penyalinan elemen <div class="shortlinku-ad"> dan tag <script async src=".../sdk/adnetwork.js">', audience: 'Publisher', readMinutes: 5 },
  { title: 'Cara Menguji Penayangan Iklan Sebelum Dipublikasikan dengan Fitur Ad Preview & Test', focus: 'penggunaan fitur Test Ad Placement untuk memeriksa pengisian kreatif dan callback impresi', audience: 'Publisher', readMinutes: 5 },
  { title: 'Panduan Menggunakan Diagnostic Console untuk Validasi Domain, CORS, dan Ad Unit ID', focus: 'pengecekan konektivitas lintas domain (cross-origin) agar iklan muncul lancar di website eksternal', audience: 'Publisher', readMinutes: 6 },
  { title: 'Cara Membaca Status Badge Real-Time (Active vs Inactive) pada Daftar Ad Units', focus: 'pemantauan sinyal tayangan WebSocket dalam 60 detik terakhir di setiap unit iklan', audience: 'Publisher', readMinutes: 4 },
  { title: 'Memahami Mengapa Iklan Tidak Muncul di Website Lain dan Langkah Troubleshooting', focus: 'pemeriksaan status verifikasi domain, header CORS, CSP website, dan kecocokan status Ad Unit', audience: 'Publisher', readMinutes: 6 },
  { title: 'Panduan Integrasi Plugin & Shortcode WordPress untuk Publisher Shortlinku', focus: 'penggunaan snippet PHP shortcode pada post atau widget sidebar tanpa mengedit tema inti', audience: 'Publisher', readMinutes: 5 },
  { title: 'Cara Menautkan Unit Google AdSense Pribadi (BYO Ad Slots) & Konfigurasi ads.txt', focus: 'pengisian Publisher ID pub-xxxx, Slot ID, serta contoh baris file ads.txt yang valid', audience: 'Publisher', readMinutes: 5 },
  { title: 'Panduan Menggunakan Website Integration Webhook untuk Sinkronisasi Event Real-Time', focus: 'pengiriman notifikasi JSON otomatis ke server publisher setiap kali impresi/klik tercatat', audience: 'Publisher', readMinutes: 6 },
  { title: 'Cara Mengatur Kategori Website agar Cocok dengan Penargetan Advertiser Premium', focus: 'penentuan niche berita, teknologi, bisnis, gaya hidup, atau edukasi secara akurat', audience: 'Publisher', readMinutes: 4 },
  { title: 'Panduan Mengaktifkan, Menjeda (Pause), atau Menghapus Ad Unit Sementara', focus: 'kontrol penuh status tayangan unit tanpa harus menghapus blok HTML dari halaman website', audience: 'Publisher', readMinutes: 4 },
  { title: 'Cara Membaca Laporan Performa Website Berdasarkan Negara, OS, dan Browser', focus: 'penggunaan filter tanggal dan pengelompokan laporan untuk mengevaluasi demografi pengunjung', audience: 'Publisher', readMinutes: 5 },
  { title: 'Panduan Memasang Ad Unit di Blogger (Blogspot) pada Bagian Sidebar dan Dalam Artikel', focus: 'penambahan gadget HTML/JavaScript di tata letak Blogger dengan struktur kode yang valid', audience: 'Publisher', readMinutes: 5 },
  { title: 'Cara Memasang Script Ad SDK pada Aplikasi Web Single Page (React, Next.js, Vue)', focus: 'pemanggilan window.ShortlinkuAdNetwork.scan() saat perpindahan rute SPA terjadi', audience: 'Publisher', readMinutes: 6 },
  { title: 'Panduan Menggunakan Content Security Policy (CSP) yang Kompatibel dengan Shortlinku SDK', focus: 'daftar directive script-src, connect-src, dan img-src yang perlu diizinkan jika situs memakai CSP ketat', audience: 'Publisher', readMinutes: 5 },
  { title: 'Cara Mengajukan Banding Trafik & Quality Score (Trafik & Banding Tab)', focus: 'penyusunan klarifikasi sumber trafik saat terdeteksi lonjakan bot atau anomali sementara', audience: 'Publisher', readMinutes: 5 },
  { title: 'Panduan Memantau Saldo Pending vs Available Balance di Dompet Publisher', focus: 'penjelasan siklus validasi pendapatan sebelum dana siap diajukan penarikan', audience: 'Publisher', readMinutes: 4 },
  { title: 'Cara Mengisi Informasi Rekening Bank, E-Wallet, dan Pengaturan Pajak Publisher', focus: 'penyimpanan metode pencairan BCA, BRI, BNI, Mandiri, SeaBank, DANA, OVO, GoPay, atau PayPal', audience: 'Publisher', readMinutes: 5 },
  { title: 'Panduan Menggunakan Fitur Sticky & Anchor Ads agar Tetap Responsif di Layar HP', focus: 'praktik terbaik posisi penempelan iklan tanpa menutupi tombol navigasi utama pengguna', audience: 'Publisher', readMinutes: 4 },
  { title: 'Cara Menghubungkan Subdomain (mis: blog.domainanda.com) ke Akun Publisher', focus: 'penanganan pencocokan host domain utama maupun subdomain di mesin Ad Exchange', audience: 'Publisher', readMinutes: 4 },
  { title: 'Panduan Mengoptimalkan Kecepatan Muat Website Saat Menjalankan Script AdNetwork', focus: 'manfaat atribut async pada tag script sehingga rendering konten utama situs tidak terblokir', audience: 'Publisher', readMinutes: 5 },
  { title: 'Cara Memanfaatkan Tab Payment History untuk Merekonsiliasi Setiap Pembayaran', focus: 'pemeriksaan status pending, approved, paid, dan catatan transaksi bank dari Admin', audience: 'Publisher', readMinutes: 4 },
  { title: 'Panduan Ekspor Laporan Pendapatan Publisher per Website untuk Audit Pajak Tahunan', focus: 'mengunduh rincian data transaksi dan klik dalam format CSV/Excel siap lapor', audience: 'Publisher', readMinutes: 4 },
  { title: 'Checklist Kepatuhan Website Publisher agar Tetap Disetujui oleh Tim Moderasi', focus: 'kelengkapan halaman Tentang Kami, Kebijakan Privasi, navigasi jelas, dan konten orisinal', audience: 'Publisher', readMinutes: 5 },
];

const ADVERTISER_SPECS: TopicSpec[] = [
  { title: 'Panduan Advertiser: Membuat Kampanye Iklan Banner, Targeting Geo & Top Up Saldo', focus: 'pendaftaran kampanye pertama, penentuan anggaran harian, pemilihan ukuran banner, dan isi saldo', audience: 'Advertiser', readMinutes: 6 },
  { title: 'Cara Mengisi Saldo Iklan via Midtrans QRIS, Virtual Account, Transfer Bank, & PayPal', focus: 'langkah top up instan maupun konfirmasi manual bukti transfer bank di menu Saldo & Invoice', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Panduan Memilih Objektif Kampanye (Traffic, Brand Awareness, Conversions)', focus: 'penyesuaian tujuan promosi dengan format materi iklan dan strategi penawaran yang tepat', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Cara Membuat Materi Iklan Banner 300x250, 728x90, 320x100 yang Menarik Klik', focus: 'desain kontras, pesan nilai produk yang singkat, dan tombol Call-to-Action yang jelas', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Panduan Memilih Model Pricing CPC, CPM, vCPM, CPA, atau Fixed pada Kampanye', focus: 'kapan membayar per klik dibandingkan per seribu tayangan sesuai kebutuhan anggaran', audience: 'Advertiser', readMinutes: 6 },
  { title: 'Cara Menggunakan Geo-Targeting Negara, Wilayah, dan Bahasa Pengunjung', focus: 'penargetan spesifik seluruh dunia, negara pilihan (Include), atau pengecualian negara tertentu', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Panduan Targeting Perangkat (Desktop, Mobile, Tablet), OS, dan Browser', focus: 'memfokuskan iklan aplikasi Android hanya ke pengguna ponsel atau produk B2B ke pengguna desktop', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Cara Mengatur Jadwal Tayang Iklan (Ad Schedule) dan Batas Anggaran Harian', focus: 'mengendalikan pengeluaran budget agar iklan tampil pada jam produktif audiens target', audience: 'Advertiser', readMinutes: 4 },
  { title: 'Panduan Memasang Conversion Pixel Shortlinku di Halaman Terima Kasih / Checkout', focus: 'penyalinan kode pixel pelacakan untuk mencatat pembelian, pendaftaran, atau lead pasca-klik', audience: 'Advertiser', readMinutes: 6 },
  { title: 'Cara Mengkloning Kampanye untuk Melakukan A/B Testing Kreatif dan Judul', focus: 'duplikasi konfigurasi targeting dengan variasi gambar atau headline berbeda untuk mencari CTR tertinggi', audience: 'Advertiser', readMinutes: 4 },
  { title: 'Panduan Mengunggah Kampanye Secara Massal Menggunakan Fitur Import CSV', focus: 'persiapan templat kolom CSV guna meluncurkan puluhan materi iklan sekaligus dalam satu proses', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Cara Memanfaatkan Live Preview Desktop & Mobile Sebelum Mengajukan Kampanye', focus: 'pemeriksaan tampilan akhir banner, gambar, dan teks deskripsi agar tidak terpotong', audience: 'Advertiser', readMinutes: 4 },
  { title: 'Panduan Mengaktifkan Peringatan Saldo Rendah & Pemakaian 80% Budget Harian', focus: 'konfigurasi ambang batas saldo dan notifikasi email otomatis agar kampanye aktif tidak mendadak berhenti', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Cara Menggunakan Strategi Bidding Manual CPC vs Auto-Optimize for Conversions', focus: 'penentuan Max Bid Cap dan persentase penyesuaian bid untuk bersaing di lelang Ad Exchange', audience: 'Advertiser', readMinutes: 6 },
  { title: 'Panduan Memilih Kategori Website Publisher yang Relevan dengan Produk Anda', focus: 'pencocokan kategori teknologi, e-commerce, berita, atau gaya hidup untuk konversi lebih tinggi', audience: 'Advertiser', readMinutes: 4 },
  { title: 'Cara Membaca Grafik Performa & Heatmap Impresi Mingguan di Advertiser Dashboard', focus: 'analisis jam dan hari puncak interaksi pengunjung dari kampanye yang sedang berjalan', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Panduan Mengunduh Invoice Kampanye Resmi dan Bukti Pembayaran Top Up', focus: 'pencetakan invoice PDF dari daftar kampanye maupun riwayat transaksi dompet pengiklan', audience: 'Advertiser', readMinutes: 4 },
  { title: 'Cara Mengekspor 50 Log Error Integrasi SDK (.json) untuk Tim Developer Pengiklan', focus: 'pengunduhan diagnostik status penayangan dan error lintas domain dari menu Advertiser Dashboard', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Panduan Mengatasi Kampanye yang Berstatus Pending Review atau Rejected oleh Admin', focus: 'checklist kebijakan materi iklan bebas konten terlarang, URL tujuan valid, dan gambar jelas', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Cara Memanfaatkan Saldo Kredit Promo (Promo Credit) di Dompet Pengiklan', focus: 'prioritas pemakaian saldo promo sebelum memotong saldo utama Advertiser saat iklan tayang', audience: 'Advertiser', readMinutes: 4 },
  { title: 'Panduan Membuat Iklan Format Native, Text Ads, dan Sponsored Link yang Efektif', focus: 'penulisan narasi persuasif yang menyatu dengan konten editorial website publisher', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Cara Menilai Kualitas Trafik dan Perlindungan Anti-Bot untuk Pengeluaran Budget', focus: 'sistem penyaringan IP velocity dan crawler agar anggaran iklan tidak terbuang pada klik otomatis', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Panduan Menghentikan Sementara (Pause), Melanjutkan, atau Mengedit Bid Kampanye Aktif', focus: 'penyesuaian cepat biaya per klik/CPM dan status tayang langsung dari tabel kampanye', audience: 'Advertiser', readMinutes: 4 },
  { title: 'Cara Mengoptimalkan Landing Page Tujuan Agar Biaya Akuisisi (CPA) Lebih Hemat', focus: 'kecepatan halaman mobile, kesesuaian penawaran iklan dengan isi halaman, dan formulir singkat', audience: 'Advertiser', readMinutes: 6 },
  { title: 'Panduan Menggunakan Log Aktivitas Advertiser untuk Melacak Perubahan Tim', focus: 'riwayat perubahan status kampanye, pembaruan bid, pengisian saldo, dan pelacakan pixel', audience: 'Advertiser', readMinutes: 4 },
  { title: 'Cara Membuat Kampanye Video Ads Singkat dengan URL Video MP4 / Embed yang Ringan', focus: 'pengaturan durasi ideal, pesan utama di 3 detik pertama, dan tautan tujuan responsif', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Panduan Ekspor Laporan Performa Pengiklan ke Format CSV, Excel (.xls), dan PDF', focus: 'dokumentasi ROI bulanan mencakup jumlah tayangan, klik valid, CTR, dan total biaya', audience: 'Advertiser', readMinutes: 4 },
  { title: 'Cara Menguji Penempatan Iklan & Konektivitas CORS Kampanye di Website Target', focus: 'penggunaan alat Test Ad Placement di Advertiser Console untuk memverifikasi rendering kreatif', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Panduan Menentukan Segmentasi Audiens Kustom (Audience Segments) pada Iklan', focus: 'penambahan kata kunci minat audiens untuk mempersempit jangkauan ke calon pembeli potensial', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Checklist Peluncuran Kampanye Perdana bagi Bisnis Baru dan Agensi Pemasaran', focus: 'rangkuman langkah mulai top up, setting targeting, pemasangan pixel, hingga pemantauan 24 jam pertama', audience: 'Advertiser', readMinutes: 5 },
];

const KEAMANAN_SPECS: TopicSpec[] = [
  { title: 'Panduan Keamanan & Pembayaran: Verifikasi Identitas (KYC), Anti-Fraud & Payout', focus: 'perlindungan akun, kelengkapan dokumen KYC KTP/Identitas, serta jadwal pencairan tanggal 1 & 15', audience: 'Semua', readMinutes: 5 },
  { title: 'Cara Mengaktifkan Autentikasi Dua Faktor (2FA TOTP) dengan Google Authenticator', focus: 'perlindungan login berlapis memakai kode OTP 6 digit dinamis dan kode cadangan', audience: 'Semua', readMinutes: 5 },
  { title: 'Panduan Lengkap Pengajuan Verifikasi Identitas (KYC) untuk Mencairkan Saldo', focus: 'persiapan foto identitas yang terbaca jelas, pengisian nama sesuai rekening, dan estimasi review Admin', audience: 'Publisher', readMinutes: 5 },
  { title: 'Cara Memeriksa dan Mencabut Sesi Perangkat Login Aktif dari Jarak Jauh', focus: 'pemantauan alamat IP, browser, dan tombol logout paksa sesi mencurigakan di Pengaturan Akun', audience: 'Semua', readMinutes: 4 },
  { title: 'Panduan Memahami Jadwal Pencairan Dana Tanggal 1 & 15 serta Minimum Penarikan', focus: 'ketentuan batas minimum Rp50.000, pemotongan biaya admin jika ada, dan status antrean payout', audience: 'Publisher', readMinutes: 4 },
  { title: 'Cara Menghindari Penipuan Mengatasnamakan Tim Admin atau Support Shortlinku', focus: 'verifikasi saluran komunikasi resmi serta larangan keras membagikan kode OTP atau password', audience: 'Semua', readMinutes: 4 },
  { title: 'Panduan Perlindungan Data Pengunjung & Hashing IP SHA-256 di Jaringan Shortlinku', focus: 'komitmen privasi minimasi data di mana alamat IP pengunjung di-hash sebelum validasi anti-bot', audience: 'Pengunjung', readMinutes: 5 },
  { title: 'Cara Mengatasi Pengajuan Penarikan Dana (Withdrawal) yang Tertunda atau Ditolak', focus: 'pengecekan kesesuaian nama pemilik rekening bank, nomor e-wallet aktif, dan status KYC', audience: 'Publisher', readMinutes: 5 },
  { title: 'Panduan Memahami Sistem Auto-Moderation, Peringatan Pelanggaran, dan Suspensi Akun', focus: 'ambang batas skor pelanggaran URL phishing, manipulasi klik, serta cara mengajukan klarifikasi', audience: 'Semua', readMinutes: 5 },
  { title: 'Cara Mengajukan Banding atas Pembekuan Sementara (Suspend) Melalui Saluran Resmi', focus: 'langkah penyampaian bukti kepemilikan website dan sumber trafik organik kepada tim kepatuhan', audience: 'Publisher', readMinutes: 5 },
  { title: 'Panduan Kebijakan Domain Terlarang, Anti-Malware, dan Pemindaian Tautan Otomatis', focus: 'daftar jenis situs yang diblokir sistem demi melindungi keamanan perangkat pengunjung akhir', audience: 'Semua', readMinutes: 4 },
  { title: 'Cara Memverifikasi Alamat Email Akun dan Mengubah Email Utama dengan Aman', focus: 'pentingnya email terverifikasi untuk pembuatan tautan permanen, notifikasi payout, dan pemulihan akun', audience: 'Semua', readMinutes: 4 },
  { title: 'Panduan Pencairan Dana ke Bank Lokal Indonesia (BCA, BRI, BNI, Mandiri, SeaBank)', focus: 'format penulisan nomor rekening, kode bank, serta estimasi waktu masuk dana antarbank', audience: 'Publisher', readMinutes: 4 },
  { title: 'Panduan Pencairan Saldo ke E-Wallet (DANA, OVO, GoPay) dan PayPal Internasional', focus: 'pengecekan limit saldo e-wallet penerima serta konversi mata uang pada pencairan PayPal USD', audience: 'Publisher', readMinutes: 4 },
  { title: 'Cara Mengatur Auto-Withdrawal dan Ambang Batas Pencairan Otomatis Akun Publisher', focus: 'otomasi permintaan payout setiap kali saldo tersedia memenuhi target yang ditentukan pengguna', audience: 'Publisher', readMinutes: 4 },
  { title: 'Panduan Melengkapi Data Informasi Pajak (Tax Info / NPWP / W-8BEN) di Pengaturan', focus: 'kepatuhan pelaporan pembayaran bagi publisher perorangan maupun badan usaha', audience: 'Publisher', readMinutes: 5 },
  { title: 'Cara Membaca Buku Besar Keuangan (Finance Ledger) untuk Transparansi Debit & Kredit', focus: 'pelacakan setiap transaksi ad_spend, publisher_earning, topup, dan withdrawal secara kronologis', audience: 'Semua', readMinutes: 5 },
  { title: 'Panduan Proses Penghapusan Akun Permanen dan Masa Tenggang 30 Hari', focus: 'cara mengajukan penghapusan akun serta cara membatalkannya sebelum batas waktu 30 hari berakhir', audience: 'Semua', readMinutes: 4 },
  { title: 'Cara Mengamankan Kunci API dan Webhook Secret dari Kebocoran Kode Repositori Publik', focus: 'penggunaan environment variables di server dan rotasi API key secara berkala', audience: 'Publisher', readMinutes: 5 },
  { title: 'Panduan Keamanan Transaksi Top Up Advertiser dan Verifikasi Bukti Transfer', focus: 'penggunaan kode pembayaran unik transfer bank agar saldo pengiklan tervalidasi cepat oleh sistem', audience: 'Advertiser', readMinutes: 5 },
  { title: 'Cara Mengenali Aktivitas Klik Mencurigakan (IP Velocity & Headless Browser)', focus: 'indikator teknis trafik tidak sah agar publisher bisa segera memblokir sumber trafik berbahaya', audience: 'Publisher', readMinutes: 5 },
  { title: 'Panduan Menjaga Keamanan Browser Pengunjung saat Mengakses Halaman Pengalihan', focus: 'penggunaan header HTTPS, referrerpolicy aman, dan penyaringan skrip pihak ketiga berbahaya', audience: 'Pengunjung', readMinutes: 4 },
  { title: 'Cara Menggunakan Kode Cadangan (Backup Codes) Saat Kehilangan Perangkat 2FA', focus: 'penyimpanan kode pemulihan satu kali pakai di tempat aman dan langkah masuk darurat', audience: 'Semua', readMinutes: 4 },
  { title: 'Panduan Hak Kekayaan Intelektual & Pelaporan Penyalahgunaan Tautan (DMCA / Abuse)', focus: 'prosedur pelaporan jika menemukan URL pendek yang menyalahgunakan merek atau materi berhak cipta', audience: 'Pengunjung', readMinutes: 4 },
  { title: 'Cara Memastikan Kepatuhan Konten Website terhadap Standar Kebijakan Pengiklan Global', focus: 'menghindari konten bajakan, perjudian, dan materi dewasa agar kampanye pengiklan premium tetap aktif', audience: 'Publisher', readMinutes: 5 },
  { title: 'Panduan Transparansi Biaya Platform (Revenue Share Publisher vs Platform Fee)', focus: 'penjelasan persentase bagi hasil untuk publisher dan potongan biaya pemrosesan transaksi', audience: 'Semua', readMinutes: 4 },
  { title: 'Cara Menggunakan Fitur Audit Keamanan Mandiri Setiap Awal Bulan', focus: 'daftar periksa rutin: ganti password berkala, cek sesi perangkat, cek API key, dan cek info rekening', audience: 'Semua', readMinutes: 4 },
  { title: 'Panduan Keamanan Jaringan CORS dan Cross-Origin Resource Policy pada Script Eksternal', focus: 'penjelasan teknis bagaimana tag script Shortlinku berjalan aman tanpa mengakses data sensitif situs lain', audience: 'Publisher', readMinutes: 5 },
  { title: 'Cara Mengelola Notifikasi Keamanan Akun Melalui Email SMTP Terenkripsi', focus: 'penerimaan peringatan instan saat terjadi login perangkat baru, penarikan dana, atau saldo iklan menipis', audience: 'Semua', readMinutes: 4 },
  { title: 'Panduan Penyelesaian Sengketa Transaksi Top Up atau Selisih Penghasilan Publisher', focus: 'dokumen bukti transfer, ID transaksi, dan waktu kejadian yang perlu dilampirkan pada tiket Admin', audience: 'Semua', readMinutes: 5 },
];

function slugifyTitle(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 96);
}

function buildDetailedContent(category: HelpArticleCategory, spec: TopicSpec, indexInCat: number): string {
  const audLabel =
    spec.audience === 'Semua'
      ? 'Pengunjung, Publisher, dan Advertiser'
      : spec.audience;

  return `${spec.title} disusun khusus untuk membantu ${audLabel} memahami dan mempraktikkan ${spec.focus} di platform SHORTLINKU secara cepat, akurat, dan sesuai standar operasional terbaru.

1. Persiapan Sebelum Memulai
Pastikan Anda sudah masuk ke akun SHORTLINKU menggunakan email terverifikasi (atau berada pada halaman publik Pusat Bantuan jika panduan ditujukan untuk umum). Periksa koneksi internet Anda serta siapkan data pendukung seperti alamat URL https:// yang valid, domain website terdaftar, atau detail akun pembayaran apabila panduan berkaitan dengan penarikan maupun kampanye.

2. Langkah Eksekusi Utama
Buka panel navigasi sesuai kebutuhan Anda di SHORTLINKU, lalu terapkan pengaturan terkait ${spec.focus}. Setiap perubahan yang Anda simpan di sistem dashboard langsung tersinkronisasi secara real-time dengan database dan mesin Ad Exchange sehingga dapat segera dipantau melalui grafik analitik maupun status langsung (WebSocket).

3. Tips Optimalisasi & Pencegahan Kendala
Selalu lakukan pengujian mandiri setelah menerapkan konfigurasi—seperti menguji pembukaan tautan pada tab penyamaran, menjalankan Diagnostic Console untuk integrasi Ad SDK lintas website, atau memeriksa ulang format rekening dan dokumen KYC sebelum mengirimkan pengajuan. Hindari aktivitas otomatis (bot) maupun pengisian data yang tidak sesuai agar Quality Score akun tetap berada pada level optimal.

4. Bantuan Lanjutan
Apabila Anda menemui kendala teknis atau membutuhkan peninjauan manual terkait topik panduan #${indexInCat + 1} pada kategori ${category}, silakan hubungi tim operasional kami melalui menu Support Center di dashboard atau kirim pesan dari halaman Hubungi Kami.`;
}

function generateCategoryArticles(
  category: HelpArticleCategory,
  prefix: string,
  specs: TopicSpec[],
  images: string[],
  authorName: string,
  dayOffsetBase: number
): HelpArticle[] {
  return specs.map((spec, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const createdDate = new Date(Date.UTC(2026, 3, 1, 8, 0, 0) + (dayOffsetBase + idx) * 3600 * 1000 * 6).toISOString();
    return {
      id: `help_${prefix}_${num}`,
      title: spec.title,
      slug: `${prefix}-${num}-${slugifyTitle(spec.title)}`,
      category,
      targetAudience: spec.audience,
      excerpt: `Panduan langkah demi langkah mengenai ${spec.focus} untuk ${
        spec.audience === 'Semua' ? 'seluruh pengguna SHORTLINKU' : spec.audience
      }.`,
      content: buildDetailedContent(category, spec, idx),
      imageUrl: images[idx % images.length],
      authorName,
      readMinutes: spec.readMinutes,
      status: 'published',
      createdAt: createdDate,
      updatedAt: createdDate,
    };
  });
}

export const SEEDED_HELP_ARTICLES: HelpArticle[] = [
  ...generateCategoryArticles(
    'Tutorial',
    'tut',
    TUTORIAL_SPECS,
    [imgTutorial, imgTutorialAlt, imgRouting],
    'Tim Edukasi Shortlinku',
    0
  ),
  ...generateCategoryArticles(
    'Pelatihan',
    'pel',
    PELATIHAN_SPECS,
    [imgPelatihan, imgPelatihanAlt, imgWorkspace],
    'Akademi Publisher Shortlinku',
    30
  ),
  ...generateCategoryArticles(
    'Panduan Publisher',
    'pub',
    PUBLISHER_SPECS,
    [imgPublisher, imgPublisherAlt, imgWorkspace],
    'Tim Integrasi Teknis',
    60
  ),
  ...generateCategoryArticles(
    'Panduan Advertiser',
    'adv',
    ADVERTISER_SPECS,
    [imgAdvertiser, imgAdvertiserAlt, imgRouting],
    'Tim Solusi Pengiklan',
    90
  ),
  ...generateCategoryArticles(
    'Panduan Keamanan & Pembayaran',
    'sec',
    KEAMANAN_SPECS,
    [imgKeamanan, imgKeamananAlt],
    'Tim Kepercayaan & Kepatuhan',
    120
  ),
];

export type FaqCategory = 'General' | 'Account' | 'Payment' | 'Technical';

export interface HelpFaqItem {
  id: string;
  category: FaqCategory;
  audience: 'Semua' | 'Pengunjung' | 'Publisher' | 'Advertiser';
  question: string;
  answer: string;
  keywords: string[];
}

export const FAQ_CATEGORIES: { id: FaqCategory; label: string; description: string }[] = [
  { id: 'General', label: 'General', description: 'Cara kerja platform, Short Link vs Direct Link, dan format iklan.' },
  { id: 'Account', label: 'Account', description: 'Verifikasi email, KYC identitas, keamanan 2FA, dan peran akun.' },
  { id: 'Payment', label: 'Payment', description: 'Minimum payout, metode pencairan, kurs mata uang, dan top-up.' },
  { id: 'Technical', label: 'Technical', description: 'SDK JavaScript, verifikasi domain DNS/HTML, Pixel, Webhook, & API.' },
];

export const HELP_CENTER_FAQS: HelpFaqItem[] = [
  // General
  {
    id: 'faq-gen-1',
    category: 'General',
    audience: 'Semua',
    question: 'Apa perbedaan Short Link Monetisasi dengan Direct Link di Shortlinku?',
    answer:
      'Short Link Monetisasi mengubah URL panjang menjadi slug singkat dengan halaman transit artikel berdurasi 15 detik sebelum pengunjung diarahkan ke tujuan. Direct Link ditujukan untuk tombol unduhan atau tautan langsung dari website/aplikasi agar pengunjung melewati halaman rotasi iklan tanpa mengubah struktur URL sumber.',
    keywords: ['short link', 'direct link', 'monetisasi', 'perbedaan', 'slug', '15 detik'],
  },
  {
    id: 'faq-gen-2',
    category: 'General',
    audience: 'Publisher',
    question: 'Bagaimana tarif CPM dan bagi hasil Publisher dihitung?',
    answer:
      'Setiap kunjungan valid yang melewati penyaringan anti-bot dan cooldown IP unik dihitung berdasarkan negara pengunjung, perangkat (Desktop/Mobile), serta kategori iklan yang tayang. Publisher menerima bagi hasil hingga persentase resmi platform secara real-time di saldo tersedia.',
    keywords: ['cpm', 'cpc', 'bagi hasil', 'revenue share', 'pendapatan', 'tarif'],
  },
  {
    id: 'faq-gen-3',
    category: 'General',
    audience: 'Pengunjung',
    question: 'Mengapa saya diminta menonaktifkan Ad-Blocker di halaman tautan?',
    answer:
      'Pendapatan kreator dan pemilik tautan berasal dari penayangan sponsor di halaman Shortlinku Ads Network. Menjeda Ad-Blocker memastikan tombol "Lanjutkan" aktif tepat waktu dan mendukung kreator mendapatkan komisi yang sah.',
    keywords: ['adblock', 'ad-blocker', 'pengunjung', 'lanjutkan', 'iklan'],
  },
  {
    id: 'faq-gen-4',
    category: 'General',
    audience: 'Advertiser',
    question: 'Format iklan apa saja yang tersedia untuk kampanye Advertiser?',
    answer:
      'Advertiser dapat memilih Banner Display (berbagai rasio mobile & desktop), Image Ads, Native Ads, Text Ads, Interstitial Fullscreen, Sponsored Link, Pop-up Redirect, dan Video Ads auto-play dengan tombol tutup berdurasi acak.',
    keywords: ['format iklan', 'banner', 'native', 'video ads', 'interstitial', 'advertiser'],
  },

  // Account
  {
    id: 'faq-acc-1',
    category: 'Account',
    audience: 'Semua',
    question: 'Mengapa saya wajib melakukan verifikasi email dan KYC identitas?',
    answer:
      'Verifikasi email melindungi akun dari akses tidak sah serta mengaktifkan pembuatan tautan dan tiket dukungan. Verifikasi KYC identitas diperlukan sebelum pengajuan penarikan saldo pertama kali untuk memenuhi kepatuhan pembayaran dan mencegah penyalahgunaan multi-akun.',
    keywords: ['kyc', 'verifikasi email', 'identitas', 'ktp', 'akun'],
  },
  {
    id: 'faq-acc-2',
    category: 'Account',
    audience: 'Semua',
    question: 'Bisakah satu akun digunakan sebagai Publisher sekaligus Advertiser?',
    answer:
      'Ya. Pilih peran "Keduanya (Publisher & Advertiser)" saat mendaftar atau aktifkan melalui pengaturan profil. Anda dapat berpindah antara Workspace Publisher dan Advertiser kapan saja tanpa perlu keluar dari akun.',
    keywords: ['both', 'role', 'workspace', 'publisher', 'advertiser', 'switch'],
  },
  {
    id: 'faq-acc-3',
    category: 'Account',
    audience: 'Semua',
    question: 'Bagaimana cara mengaktifkan autentikasi dua faktor (2FA) dan memeriksa sesi login?',
    answer:
      'Buka menu Pengaturan Akun > Keamanan, pindai QR Code TOTP menggunakan Google Authenticator atau Authy, lalu simpan kode verifikasi. Pada bagian Manajemen Sesi Perangkat, Anda juga dapat melihat riwayat IP login dan mencabut sesi browser lain dari jarak jauh.',
    keywords: ['2fa', 'totp', 'keamanan', 'sesi', 'device', 'password'],
  },
  {
    id: 'faq-acc-4',
    category: 'Account',
    audience: 'Semua',
    question: 'Apa yang harus dilakukan jika akun terkena pembatasan atau penangguhan?',
    answer:
      'Periksa alasan penangguhan dan indikator Traffic Quality Score pada pemberitahuan akun. Jika Anda yakin trafik berasal dari pengunjung organik yang sah, kirimkan bukti sumber trafik melalui formulir banding atau Contact Support agar tim kepatuhan dapat meninjau ulang.',
    keywords: ['suspend', 'banned', 'banding', 'appeal', 'fraud', 'penangguhan'],
  },

  // Payment
  {
    id: 'faq-pay-1',
    category: 'Payment',
    audience: 'Publisher',
    question: 'Berapa batas minimum payout dan metode pencairan apa yang didukung?',
    answer:
      'Minimum penarikan saldo menyesuaikan konfigurasi platform (tampil otomatis sesuai kurs pilihan Anda di halaman Pricing dan menu Withdraw). Pencairan mendukung Transfer Bank lokal Indonesia, E-Wallet (DANA, OVO, GoPay, ShopeePay), serta PayPal.',
    keywords: ['minimum payout', 'withdraw', 'penarikan', 'bank', 'ewallet', 'paypal', 'dana'],
  },
  {
    id: 'faq-pay-2',
    category: 'Payment',
    audience: 'Publisher',
    question: 'Bagaimana cara mengunduh bukti pembayaran / struk PDF bulanan?',
    answer:
      'Masuk ke Dashboard Publisher lalu buka tab Payout History atau Riwayat Pembayaran. Klik tombol "Unduh PDF" pada baris transaksi pencairan yang diinginkan untuk menghasilkan struk pembayaran resmi lengkap dengan rincian akun tujuan.',
    keywords: ['struk', 'pdf', 'invoice', 'riwayat pembayaran', 'payout history'],
  },
  {
    id: 'faq-pay-3',
    category: 'Payment',
    audience: 'Semua',
    question: 'Apakah saldo dan pendapatan dihitung dalam USD atau IDR?',
    answer:
      'Buku besar internal menggunakan dolar AS (USD) sebagai basis stabil lintas negara. Namun seluruh dashboard mendukung konversi real-time ke IDR, EUR, GBP, SGD, dan mata uang lokal lain menggunakan pembaruan kurs berkala di menu pemilih mata uang.',
    keywords: ['mata uang', 'currency', 'usd', 'idr', 'kurs', 'konversi'],
  },
  {
    id: 'faq-pay-4',
    category: 'Payment',
    audience: 'Advertiser',
    question: 'Metode apa saja yang tersedia untuk Top-Up saldo iklan Advertiser?',
    answer:
      'Advertiser dapat mengisi saldo melalui QRIS, Virtual Account Bank, Transfer Bank manual, maupun PayPal. Anda juga bisa mengaktifkan peringatan saldo rendah dan batas anggaran harian agar pengeluaran kampanye tetap terkendali.',
    keywords: ['top up', 'topup', 'deposit', 'qris', 'virtual account', 'saldo iklan'],
  },

  // Technical
  {
    id: 'faq-tech-1',
    category: 'Technical',
    audience: 'Publisher',
    question: 'Bagaimana cara memverifikasi kepemilikan domain website di menu My Websites?',
    answer:
      'Tambahkan domain situs Anda lalu pilih salah satu metode verifikasi: DNS TXT Record, Tag <meta> di <head>, unggah file HTML verifikasi ke root domain, cuplikan JavaScript SDK, atau endpoint API. Setelah terpasang, klik tombol Verifikasi untuk pengecekan otomatis.',
    keywords: ['verifikasi domain', 'dns', 'txt', 'meta tag', 'html file', 'website'],
  },
  {
    id: 'faq-tech-2',
    category: 'Technical',
    audience: 'Publisher',
    question: 'Di mana saya mendapatkan kode JavaScript Ad Unit dan bagaimana cara memasangnya?',
    answer:
      'Setelah website berstatus terverifikasi, buka menu Ad Units lalu buat unit iklan sesuai ukuran (mis. 300x250, 728x90, Native, atau Responsive). Salin kode <div class="shortlinku-ad"> beserta tag <script async src=".../sdk/adnetwork.js"> ke template HTML, sidebar, atau widget WordPress Anda.',
    keywords: ['sdk', 'javascript', 'ad unit', 'script', 'wordpress', '300x250'],
  },
  {
    id: 'faq-tech-3',
    category: 'Technical',
    audience: 'Advertiser',
    question: 'Bagaimana cara kerja Conversion Pixel dan Webhooks HMAC-SHA256?',
    answer:
      'Pasang snippet Conversion Pixel di halaman konfirmasi pendaftaran atau checkout website Anda untuk mencatat konversi pasca-klik. Untuk integrasi server-to-server, daftarkan URL endpoint di tab Webhooks Advertiser Dashboard; setiap payload POST ditandatangani dengan secret HMAC-SHA256 pada header permintaan.',
    keywords: ['pixel', 'conversion', 'webhook', 'hmac', 'sha256', 'post'],
  },
  {
    id: 'faq-tech-4',
    category: 'Technical',
    audience: 'Publisher',
    question: 'Bagaimana cara memendekkan URL secara massal (Bulk) atau melalui REST API v1?',
    answer:
      'Untuk pemendekan tanpa kode, gunakan alat Bulk URL Shortener di Dashboard Publisher dengan menempel daftar URL atau mengunggah file .csv/.txt hingga 50 URL per batch beserta ekspor CSV. Untuk otomasi sistem, buat API Key & Secret di menu Developer API dan panggil endpoint POST /api/v1/shorten.',
    keywords: ['api', 'rest api', 'bulk', 'csv', 'shorten', 'x-api-key', 'audit seo'],
  },
];

