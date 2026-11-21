import { Article, ArticleCategory } from '../types';
import imgBeritaEkonomi from '../assets/images/article_berita_ekonomi_1794666014373.jpg';
import imgBeritaSiber from '../assets/images/article_berita_siber_1794666014720.jpg';
import imgBeritaInfra from '../assets/images/article_berita_infrastruktur_1794666015690.jpg';
import imgSportBulutangkis from '../assets/images/article_sport_bulutangkis_1794666016241.jpg';
import imgSportSepakbola from '../assets/images/article_sport_sepakbola_1794666015455.jpg';
import imgMasakRendang from '../assets/images/article_masak_rendang_1794666015967.jpg';
import imgMasakSoto from '../assets/images/article_masak_soto_1794666016365.jpg';
import imgMasakNastar from '../assets/images/article_masak_nastar_1794666018328.jpg';
import imgBelanjaGadget from '../assets/images/article_belanja_gadget_1794666017798.jpg';
import imgBelanjaDapur from '../assets/images/article_belanja_dapur_1794666018315.jpg';

export const ARTICLE_CATEGORIES: ArticleCategory[] = [
  'Berita',
  'Sport',
  'Aneka Masak',
  'Aneka Belanja',
];

export const ARTICLE_GALLERY_CHOICES: { label: string; category: ArticleCategory; url: string }[] = [
  { label: 'Ekonomi Digital Jakarta', category: 'Berita', url: imgBeritaEkonomi },
  { label: 'Analitik & Keamanan Siber', category: 'Berita', url: imgBeritaSiber },
  { label: 'Menara Jaringan 5G Nusantara', category: 'Berita', url: imgBeritaInfra },
  { label: 'Arena Bulu Tangkis', category: 'Sport', url: imgSportBulutangkis },
  { label: 'Stadion Sepak Bola Malam', category: 'Sport', url: imgSportSepakbola },
  { label: 'Rendang Daging Sapi', category: 'Aneka Masak', url: imgMasakRendang },
  { label: 'Soto Ayam Lamongan Koya', category: 'Aneka Masak', url: imgMasakSoto },
  { label: 'Kue Nastar Nanas Lumer', category: 'Aneka Masak', url: imgMasakNastar },
  { label: 'Laptop & Gadget Kerja', category: 'Aneka Belanja', url: imgBelanjaGadget },
  { label: 'Belanja Bahan Dapur Segar', category: 'Aneka Belanja', url: imgBelanjaDapur },
];

export const SEEDED_ARTICLES: Article[] = [
  {
    id: 'art_berita_ekonomi_digital',
    title: 'Transformasi Ekonomi Digital Indonesia Dorong Pertumbuhan Kreator dan Publisher Lokal',
    slug: 'transformasi-ekonomi-digital-indonesia-publisher-lokal',
    category: 'Berita',
    excerpt:
      'Ekonomi digital nasional terus mencatatkan akselerasi kuat seiring meningkatnya adopsi pembayaran nontunai dan monetisasi konten mandiri oleh kreator daerah.',
    content:
      'Pertumbuhan ekosistem ekonomi digital di Indonesia dalam beberapa tahun terakhir menunjukkan tren yang semakin matang dan inklusif. Tidak lagi hanya berpusat di kota-kota besar seperti Jakarta, Surabaya, dan Bandung, gelombang pelaku usaha digital kini tumbuh pesat di berbagai kota lapis kedua dan ketiga berkat pemerataan akses perbankan digital.\n\nSalah satu sektor yang paling merasakan dampak positifnya adalah industri penerbitan konten dan publisher independen. Dengan semakin banyaknya pembaca yang mengakses berita, tutorial, serta ulasan produk melalui perangkat seluler, pemilik situs web dan pengelola komunitas daring memiliki peluang lebih luas untuk memonetisasi trafik secara terukur dan transparan.\n\nPara pengamat ekonomi menilai bahwa integrasi sistem verifikasi lalu lintas pengunjung, perlindungan anti-bot, serta metode pencairan dana instan ke rekening bank maupun dompet digital menjadi faktor kunci kepercayaan publisher. Ketika proses distribusi iklan berjalan sehat tanpa spam, pengiklan lokal pun lebih berani mengalokasikan anggaran promosi untuk menjangkau konsumen Indonesia secara tepat sasaran.',
    imageUrl: imgBeritaEkonomi,
    authorName: 'Redaksi Ekonomi Shortlinku',
    readMinutes: 3,
    status: 'published',
    createdAt: '2026-03-01T08:00:00.000Z',
    updatedAt: '2026-03-01T08:00:00.000Z',
  },
  {
    id: 'art_berita_keamanan_siber',
    title: 'Keamanan Siber dan Proteksi Tautan Pintar Jadi Standar Baru Bisnis Daring',
    slug: 'keamanan-siber-proteksi-tautan-pintar-bisnis-daring',
    category: 'Berita',
    excerpt:
      'Penyaringan domain berbahaya dan deteksi klik otomatis kini menjadi fondasi wajib bagi platform distribusi tautan agar pengguna terhindar dari tautan phishing.',
    content:
      'Meningkatnya aktivitas transaksi daring mendorong perusahaan teknologi untuk menempatkan keamanan siber pada prioritas tertinggi. Setiap harinya, jutaan tautan dibagikan melalui pesan singkat, media sosial, dan artikel blog. Tanpa mekanisme penyaringan berlapis, pengguna internet awam rentan diarahkan ke laman palsu yang menyerupai situs resmi.\n\nTeknologi proteksi tautan modern bekerja dengan memindai reputasi domain tujuan secara waktu nyata sebelum pengalihan dilakukan. Sistem akan memeriksa kesesuaian sertifikat keamanan, daftar hitam malware global, serta pola perilaku klik mencurigakan yang dihasilkan oleh skrip bot otomatis.\n\nBagi pengiklan dan publisher, proteksi ini memberikan manfaat ganda: pengunjung memperoleh jaminan halaman aman sebelum melanjutkan perjalanan ke situs tujuan, sementara pengiklan terlindungi dari pemborosan anggaran akibat klik palsu yang tidak dilakukan manusia.',
    imageUrl: imgBeritaSiber,
    authorName: 'Tim Riset Teknologi',
    readMinutes: 3,
    status: 'published',
    createdAt: '2026-03-02T09:15:00.000Z',
    updatedAt: '2026-03-02T09:15:00.000Z',
  },
  {
    id: 'art_berita_infrastruktur_5g',
    title: 'Perluasan Jaringan 5G dan Serat Optik Mempercepat Akses Informasi Hingga Pesisir',
    slug: 'perluasan-jaringan-5g-serat-optik-percepat-akses-informasi',
    category: 'Berita',
    excerpt:
      'Pembangunan menara telekomunikasi generasi terbaru di wilayah kepulauan membuka peluang baru bagi pendidikan daring, UMKM, dan jurnalisme warga.',
    content:
      'Konektivitas berkecepatan tinggi kini bukan lagi kemewahan, melainkan kebutuhan dasar untuk menggerakkan produktivitas masyarakat. Proyek perluasan jaringan serat optik darat dan laut yang dipadukan dengan pemancar 5G mulai menjangkau kawasan pesisir serta sentra wisata baru di nusantara.\n\nDengan latensi rendah dan kapasitas unggah yang jauh lebih stabil, pelaku UMKM di daerah dapat memamerkan katalog produk mereka secara langsung melalui video beresolusi tinggi. Di sisi lain, pelajar dan mahasiswa di luar pulau Jawa dapat mengikuti kelas siaran langsung tanpa hambatan putus sambungan.\n\nOperator telekomunikasi juga berfokus pada efisiensi energi menara pemancar dengan memanfaatkan panel surya hibrida di titik-titik terpencil, memastikan jaringan tetap siaga selama 24 jam bahkan saat pasokan listrik konvensional mengalami gangguan cuaca.',
    imageUrl: imgBeritaInfra,
    authorName: 'Koresponden Nusantara',
    readMinutes: 3,
    status: 'published',
    createdAt: '2026-03-03T10:30:00.000Z',
    updatedAt: '2026-03-03T10:30:00.000Z',
  },
  {
    id: 'art_sport_bulutangkis',
    title: 'Atlet Bulu Tangkis Muda Indonesia Siap Bersinar di Turnamen Super Series Asia',
    slug: 'atlet-bulu-tangkis-muda-indonesia-super-series-asia',
    category: 'Sport',
    excerpt:
      'Regenerasi pebulu tangkis pelatnas menunjukkan progres menjanjikan pada sektor tunggal maupun ganda dengan pola permainan cepat dan pertahanan rapat.',
    content:
      'Panggung bulu tangkis Asia kembali memanas seiring masuknya deretan pemain muda Indonesia ke babak utama turnamen bergengsi awal musim. Setelah menjalani pemusatan latihan intensif selama tiga bulan terakhir, para atlet pelapis ini tampil percaya diri menghadapi unggulan dunia dengan tempo permainan agresif sejak poin pertama.\n\nPelatih kepala menekankan bahwa kunci keberhasilan atlet muda terletak pada konsistensi transisi dari bertahan ke menyerang, terutama saat menghadapi reli panjang di gim penentuan. Penggunaan analisis video berbasis data juga membantu tim membaca kebiasaan arah pukulan lawan secara lebih akurat.\n\nDukungan penuh penonton di arena dalam negeri selalu menjadi energi tambahan yang sulit ditandingi. Dengan menjaga kebugaran fisik dan ketenangan mental di poin-poin kritis, generasi baru bulu tangkis Indonesia optimistis membawa pulang gelar juara ke tanah air.',
    imageUrl: imgSportBulutangkis,
    authorName: 'Desk Olahraga Nasional',
    readMinutes: 3,
    status: 'published',
    createdAt: '2026-03-04T11:00:00.000Z',
    updatedAt: '2026-03-04T11:00:00.000Z',
  },
  {
    id: 'art_sport_sepakbola',
    title: 'Strategi Modern Pelatih Liga Nasional Mengoptimalkan Kebugaran dan Transisi Cepat',
    slug: 'strategi-modern-pelatih-liga-nasional-transisi-cepat',
    category: 'Sport',
    excerpt:
      'Pendekatan sport science, pemantauan detak jantung GPS, dan rotasi skuad terukur kini menjadi penentu konsistensi klub sepanjang musim kompetisi.',
    content:
      'Sepak bola profesional modern menuntut intensitas lari berkecepatan tinggi yang jauh lebih besar dibandingkan satu dekade lalu. Klub-klub di liga nasional kini mulai mengadopsi perangkat pemantau kebugaran berbasis GPS di setiap sesi latihan guna mencegah cedera otot akibat kelelahan berlebih.\n\nDi atas lapangan, pola pressing tinggi yang terkoordinasi menuntut komunikasi rapat antar lini. Ketika bola berhasil direbut di area tengah, pemain sayap langsung bergerak menusuk ruang kosong hanya dalam hitungan detik untuk menciptakan peluang tembakan bersih ke gawang lawan.\n\nSelain taktik, manajemen klub juga memperhatikan asupan nutrisi personal dan kualitas pemulihan pasca pertandingan tandang. Kombinasi antara disiplin taktik, data kebugaran, dan kedalaman bangku cadangan menjadi resep utama tim papan atas dalam menjaga peluang juara hingga pekan terakhir.',
    imageUrl: imgSportSepakbola,
    authorName: 'Analis Sepak Bola',
    readMinutes: 3,
    status: 'published',
    createdAt: '2026-03-05T13:20:00.000Z',
    updatedAt: '2026-03-05T13:20:00.000Z',
  },
  {
    id: 'art_masak_rendang',
    title: 'Resep Rendang Daging Sapi Empuk Bumbu Rempah Asli Minang Tanpa Ribet',
    slug: 'resep-rendang-daging-sapi-empuk-bumbu-rempah-minang',
    category: 'Aneka Masak',
    excerpt:
      'Panduan langkah demi langkah memasak rendang daging sapi khas Minang dengan santan kental, serai, lengkuas, dan daun kunyit hingga bumbu meresap sempurna.',
    content:
      'Rendang selalu memiliki tempat istimewa di meja makan keluarga Indonesia, baik untuk hidangan akhir pekan maupun sajian hari raya. Rahasia rendang yang empuk dan kaya rasa sebenarnya terletak pada kesabaran mengolah santan segar bersama bumbu halus yang seimbang komposisinya.\n\nSiapkan 1 kilogram daging sapi bagian has dalam atau sengkel yang dipotong berlawanan arah serat agar tidak hancur saat dimasak lama. Haluskan bawang merah, bawang putih, cabai merah keriting, jahe, kunyit, dan kemiri sangrai, lalu tumis sebentar bersama serai memar, lengkuas, daun jeruk, daun salam, serta selembar daun kunyit.\n\nTuangkan santan kental dari dua butir kelapa tua dan masak dengan api sedang sambil sesekali diaduk agar santan tidak pecah. Setelah kuah mulai menyusut menjadi kalio berwarna cokelat keemasan, kecilkan api ke level paling rendah dan terus aduk perlahan hingga minyak kelapa keluar alami dan bumbu menempel pekat pada setiap potongan daging.',
    imageUrl: imgMasakRendang,
    authorName: 'Dapur Nusantara',
    readMinutes: 4,
    status: 'published',
    createdAt: '2026-03-06T07:45:00.000Z',
    updatedAt: '2026-03-06T07:45:00.000Z',
  },
  {
    id: 'art_masak_soto',
    title: 'Cara Membuat Soto Ayam Lamongan Kuah Kuning Gurih Lengkap dengan Koya Renyah',
    slug: 'cara-membuat-soto-ayam-lamongan-kuah-kuning-koya',
    category: 'Aneka Masak',
    excerpt:
      'Kombinasi kaldu ayam kampung, kunyit bakar, dan taburan bubuk koya kerupuk udang menciptakan semangkuk soto hangat yang menggugah selera.',
    content:
      'Soto Ayam Lamongan dikenal luas karena cita rasa kuahnya yang bening kekuningan namun tetap terasa gurih mendalam berkat campuran bubuk koya di atasnya. Hidangan berkuah hangat ini sangat cocok disajikan kapan saja bersama nasi putih hangat, soun, irisan kol segar, dan telur rebus.\n\nUntuk menghasilkan kaldu yang harum, rebus ayam kampung atau ayam pejantan bersama daun salam, serai, dan jahe memar hingga empuk. Sementara itu, haluskan bawang merah, bawang putih, kemiri sangrai, ketumbar, serta kunyit yang telah dibakar sebentar untuk menghilangkan aroma langu sebelum ditumis sampai benar-benar matang.\n\nMasukkan bumbu tumis ke dalam panci kaldu dan masak dengan api kecil selama dua puluh menit. Untuk membuat koya autentik, haluskan kerupuk udang goreng bersama bawang putih goreng renyah hingga menjadi bubuk halus. Sajikan soto dengan perasan jeruk nipis segar dan sambal rawit sesuai selera.',
    imageUrl: imgMasakSoto,
    authorName: 'Chef Rina Kartika',
    readMinutes: 3,
    status: 'published',
    createdAt: '2026-03-07T08:30:00.000Z',
    updatedAt: '2026-03-07T08:30:00.000Z',
  },
  {
    id: 'art_masak_nastar',
    title: 'Rahasia Kue Nastar Selai Nanas Lumer di Mulut dengan Olesan Kuning Telur Mengilap',
    slug: 'rahasia-kue-nastar-selai-nanas-lumer-mengilap',
    category: 'Aneka Masak',
    excerpt:
      'Takaran mentega dingin, tepung protein rendah, dan teknik pemanggangan dua tahap agar permukaan nastar mulus tanpa retak saat matang.',
    content:
      'Membuat kue nastar yang lembut di bagian luar sekaligus memiliki isian selai nanas manis-asam yang kenyal membutuhkan ketelitian dalam mengocok bahan lemak. Hindari mengocok mentega dan gula halus terlalu lama; cukup sekitar satu hingga dua menit sampai tercampur rata agar adonan tidak melebar saat masuk ke dalam oven.\n\nGunakan campuran mentega wijsman dan margarin berkualitas untuk mendapatkan aroma wangi sekaligus tekstur kokoh yang tidak mudah hancur saat ditata di dalam stoples. Pastikan selai nanas dimasak bersama kayu manis dan cengkih hingga benar-benar kering kesat sehingga mudah dipulung menjadi bulatan kecil.\n\nPanggang adonan nastar pada suhu 140 derajat Celcius selama kurang lebih dua puluh menit terlebih dahulu, keluarkan dan biarkan hangat sebelum dioles campuran kuning telur omega dan sedikit susu cair. Panggang kembali selama delapan menit hingga permukaan kue berwarna kuning keemasan yang cantik dan mengilap.',
    imageUrl: imgMasakNastar,
    authorName: 'Komunitas Baking ID',
    readMinutes: 4,
    status: 'published',
    createdAt: '2026-03-08T09:00:00.000Z',
    updatedAt: '2026-03-08T09:00:00.000Z',
  },
  {
    id: 'art_belanja_gadget',
    title: 'Panduan Cerdas Memilih Laptop Produktivitas dan Gadget Hemat Daya untuk Kerja Harian',
    slug: 'panduan-memilih-laptop-produktivitas-gadget-hemat-daya',
    category: 'Aneka Belanja',
    excerpt:
      'Sebelum membeli perangkat kerja baru, perhatikan kapasitas RAM minimal, jenis layar nyaman di mata, garansi resmi, serta perbandingan harga antar toko.',
    content:
      'Membeli laptop atau ponsel kerja baru sering kali membuat bingung karena banyaknya varian prosesor dan promo musiman di marketplace. Agar anggaran belanja teknologi tepat guna, langkah pertama adalah memetakan kebutuhan utama harian Anda: apakah lebih banyak mengetik dokumen, mengelola dasbor daring, atau mengolah foto dan video beresolusi tinggi.\n\nUntuk pekerjaan berbasis peramban modern dan multitasking lancar, pilih perangkat dengan kapasitas memori minimal 16 GB RAM serta penyimpanan SSD NVMe berkecepatan tinggi. Pastikan juga layar memiliki tingkat kecerahan minimal 300 nits dengan lapisan anti-silau agar tetap nyaman digunakan di ruangan terang maupun kafe.\n\nSelalu bandingkan harga di toko resmi bergaransi distributor Indonesia, periksa ulasan pembeli asli lengkap dengan foto paket, serta manfaatkan fitur cicilan nol persen atau voucher cashback tanggal kembar agar total pengeluaran menjadi jauh lebih hemat.',
    imageUrl: imgBelanjaGadget,
    authorName: 'Kurator Belanja Tech',
    readMinutes: 3,
    status: 'published',
    createdAt: '2026-03-09T10:15:00.000Z',
    updatedAt: '2026-03-09T10:15:00.000Z',
  },
  {
    id: 'art_belanja_dapur',
    title: 'Tips Belanja Bahan Dapur Segar dan Menyusun Stok Mingguan agar Lebih Hemat',
    slug: 'tips-belanja-bahan-dapur-segar-stok-mingguan-hemat',
    category: 'Aneka Belanja',
    excerpt:
      'Perencanaan menu tujuh hari, cara menyimpan sayuran di kulkas agar tetap renyah, dan trik memaksimalkan promo grosir bahan pokok keluarga.',
    content:
      'Mengatur pengeluaran belanja dapur tanpa mengurangi kualitas gizi keluarga bisa dimulai dengan kebiasaan sederhana: membuat daftar menu mingguan sebelum berangkat ke pasar atau membuka aplikasi belanja bahan segar. Dengan catatan yang jelas, Anda dapat menghindari pembelian impulsif bahan makanan yang berisiko layu sebelum sempat dimasak.\n\nSaat memilih sayuran hijau, perhatikan bagian pangkal batang yang masih kaku dan daun yang tidak berair. Setelah tiba di rumah, lap kering sayuran dengan tisu dapur lalu simpan dalam wadah kedap udara berlapis tisu agar kesegarannya bertahan hingga satu minggu penuh di lemari es.\n\nUntuk kebutuhan pokok tahan lama seperti beras, minyak goreng, kecap, dan bumbu kering, manfaatkan paket grosir bulanan atau promo pengiriman gratis. Mencatat selisih harga per kilogram membantu keluarga menghemat hingga dua puluh persen anggaran belanja bulanan.',
    imageUrl: imgBelanjaDapur,
    authorName: 'Redaksi Gaya Hidup',
    readMinutes: 3,
    status: 'published',
    createdAt: '2026-03-10T11:30:00.000Z',
    updatedAt: '2026-03-10T11:30:00.000Z',
  },
];
