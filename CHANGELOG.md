# Changelog

Semua perubahan penting pada proyek **trawangan** didokumentasikan di berkas ini.
Format penulisan mengacu pada standar [Keep a Changelog](https://keepachangelog.com/id/1.1.0/) dan proyek ini mematuhi prinsip [Semantic Versioning](https://semver.org/lang/id/).

---

## [0.81.0] - 2026-12-29

### 🔄 Diubah (Changed)
- **Tipografi Metrik & Label Otomatis di Grafik Kini Selaras dengan Pengaturan Huruf:**
  - Seluruh teks metrik, badge, dan label otomatis pada alat gambar (seperti *Long/Short Position*, kotak ukur, catatan & label harga, *Fibonacci*, *Regression Channel*, *Info Line*, *Trend Angle*, *Pattern*, *Magnifier*, dan *Quick Measure*) kini otomatis mengikuti ukuran huruf dan jenis font pilihan Anda di **Pengaturan → Tampilan → Tipografi** secara langsung tanpa perlu memuat ulang grafik.
  - Label angka pada garis info (*Info Line*) menggunakan font *monospace* pilihan Anda agar lebih rapi dan mudah dibaca, sementara teks manual tetap menghormati ukuran bawaan Anda dan dapat diubah kapan saja lewat editor teks.
- **Optimasi Besar Penggunaan RAM, CPU Idle, Startup, & Kelancaran 120Hz:**
  - **Penggunaan RAM jauh lebih terkendali:** Memori penyimpanan data candlestick lintas bursa, multi-pane, dan perpindahan *workspace* kini memiliki batas kapasitas terkelola serta pembersihan otomatis saat grafik ditutup atau berpindah tampilan, sehingga RAM tidak terus membengkak pada sesi charting panjang.
  - **Startup lebih cepat & ringan:** Modul opsional seperti ekspor gambar/CSV, panel overlay eksekusi broker (saat fitur eksekusi tidak diaktifkan), dan jembatan integrasi eksternal kini hanya dimuat saat benar-benar dibutuhkan.
  - **Lebih hemat CPU & baterai saat aplikasi tidak terlihat:** Pemantauan status broker dan detak koneksi WebSocket otomatis melambat atau dijeda saat jendela aplikasi diminimalkan atau tidak aktif, lalu langsung segar kembali begitu Anda membukanya.
  - **Penyimpanan lokal & mesin indikator Pine lebih efisien:** Cache basis data lokal diperingkas dan pengambilan data cadangan diproses di latar belakang agar tampilan tidak tersendat, sementara mesin indikator Pine otomatis melepas memorinya setelah 60 detik tidak ada indikator aktif dan langsung hidup kembali secara mulus saat indikator dipasang lagi.
  - **Overlay harga lebih mulus di layar 60–120Hz:** Pembaruan posisi label harga pada skala samping kini lebih halus dengan beban pemrosesan yang jauh lebih ringan saat menggeser atau memperbesar grafik.

### 🐛 Diperbaiki (Fixed)
- **Teks Metrik Tidak Lagi Terpotong atau Saling Bertumpuk:**
  - Memperbaiki ukuran kotak dan jarak label otomatis agar tetap proporsional dan tidak terpotong saat menggunakan ukuran huruf besar (`14–16 px`), serta otomatis menyembunyikan sub-label target/stop pada zona *Long/Short Position* yang terlalu sempit agar tidak saling bertabrakan.

## [0.80.0] - 2026-12-28

### 🚀 Ditambahkan (Added)
- **Jam Siklus Quarterly Theory (QT Cycle Clock) di Bilah Status:**
  - Kini Anda bisa memantau 7 lapis siklus waktu *Quarterly Theory* (**Yearly**, **Quarterly**, **Monthly**, **Weekly**, **Daily**, **90m**, dan **Micro 22.5m**) langsung dari pill **Market Sessions** di bilah status bawah, aktif secara bawaan dan otomatis menyesuaikan zona waktu New York (*EST/EDT* sadar DST).
  - Menyajikan **8 True Opens** (*True Year Open*, *True Month Open*, *True Week Open*, *True Day Open*, *True Asia Open*, *True London Open*, *True NY Open*, dan *True Afternoon Open*) serta penanda otomatis jendela waktu penting: **Best NY 90m** (`09:00–10:30 NY`), **Macro 1–3** (`09:45–10:15`, `10:45–11:15`, `11:45–12:15 NY`), dan **ICT Silver Bullet** (London `03:00–04:00 NY`, NY AM `10:00–11:00 NY`, NY PM `14:00–15:00 NY`).
  - **Saat diarahkan kursor (hover):** Menampilkan strip **QT 24 jam** dengan palet warna ramah buta warna (*Okabe-Ito* `Q1–Q4`) lengkap dengan penanda *True Opens*, pita sorotan *Macro*/*Silver Bullet*, serta **satu garis waktu vertikal utuh** yang menembus strip QT dan baris sesi bursa (New York, London, Tokyo) secara serempak.
  - **Saat diklik:** Membuka panel detail dengan tab **QT Cycles** dan **Exchanges**, jam live `Local · NY · UTC`, kartu **Now & Next** dengan hitung mundur transisi terdekat, susunan 7 lapis fraktal lengkap dengan bar progres, serta daftar 5 agenda terdekat (*Upcoming*) dalam jam lokal pilihan Anda sekaligus jam New York.
  - Penanganan kalender perdagangan NY otomatis: hari Jumat tampil sebagai **Fri (Non-Q)** pada baris *Weekly* sementara siklus *Daily/90m/Micro* tetap berjalan; akhir pekan (Jumat `18:00 NY` hingga Minggu sebelum `18:00 NY`) berstatus **Weekend** dengan hitung mundur ke pembukaan **Weekly Q1 / Asia Q1**.
- **Saklar Cepat & Pengaturan QT Cycle Clock:**
  - Kini Anda bisa menyalakan atau mematikan tampilan *QT Cycle Clock* kapan saja lewat tombol cepat **QT Cycles: ON/OFF** di bagian bawah panel **Market Sessions**, atau melalui **Pengaturan → Umum → Zona Waktu & Sesi Pasar** (juga langsung ditemukan lewat pencarian Pengaturan dengan kata kunci seperti `quarterly`, `qt`, `true open`, `macro`, atau `silver bullet`). Saat dimatikan, bilah status kembali penuh ke tampilan jam bursa standar (*Exchange Session Hours*).

### 🔄 Diubah (Changed)
- **Peningkatan Aksesibilitas & Kerapian Panel Market Sessions:**
  - Navigasi keyboard pada tab **QT Cycles | Exchanges** (`ArrowLeft`, `ArrowRight`, `Home`, `End`) kini langsung memindahkan fokus ke tab tujuan, label dan tooltip mengikuti pilihan bahasa aplikasi (Jawa Ngoko Arekan, Indonesia, Inggris), ukuran teks mengikuti skala tipografi pilihan pengguna, serta kontras warna indikator tetap tajam di tema gelap maupun tema terang.

## [0.79.0] - 2026-12-27

### 🚀 Ditambahkan (Added)
- **Pencarian Setelan Instan & Lompat Otomatis di Pengaturan:**
  - Kini Anda bisa mencari lebih dari 60 pengaturan lintas semua tab langsung dari kolom pencarian di bagian atas panel kiri Pengaturan (tekan **`/`** atau **`Ctrl+K`** saat jendela Pengaturan terbuka).
  - Hasil pencarian tampil lengkap dengan jalur kategori dan jumlah kecocokan di tiap tab. Klik salah satu hasil untuk langsung berpindah ke tab terkait, menggulir ke baris setelan, dan memberi sorotan singkat agar mudah ditemukan.
- **Mode *Intip Chart* (Live Peek) Saat Mengubah Tampilan & Grafik:**
  - Di tab **Tampilan** dan **Grafik**, kini tersedia tombol **Intip Chart** di header Pengaturan. Saat aktif, latar belakang menjadi transparan dan jendela Pengaturan bergeser rapi agar Anda bisa mencoba tema, palet warna, atau setelan grafik sambil langsung melihat hasilnya pada grafik di belakangnya.
- **Tab Notifikasi & Alert Relay Terpisah:**
  - Seluruh pengaturan notifikasi lokal, Telegram, Discord, dan **Cloud Alert Relay 24/7** kini memiliki tab **Notifikasi** sendiri yang lebih lapang dan tertata, sehingga tidak lagi menumpuk di tab Umum.
- **Editor Teks Gambar Terpadu Satu Pintu (`F2` & Klik Ganda):**
  - Cukup klik tombol **`T`** pada bilah melayang di dekat objek gambar, **klik ganda** objek gambar, atau tekan **`F2`** saat objek terpilih untuk langsung menulis label dengan kursor otomatis aktif di kotak teks.
  - Mendukung ukuran huruf presisi **8–48 px** (stepper `-/+` dan chip ukuran cepat), tebal (**Bold**), miring (*Italic*), warna teks, posisi perataan **3×3**, serta **Latar Label (Pill)** tersendiri dengan pengaturan warna, transparansi, dan garis tepi tanpa mengubah warna isi kotak.
  - Kini berlaku lebih luas pada berbagai alat gambar: garis mendatar, sinar mendatar, garis vertikal, garis silang (*cross line*), *trend line*, kanal (*parallel channel*), *Fibonacci*, *Gann*, kotak ukur (*measure box*), serta berbagai kotak dan catatan.
  - Gunakan **`Ctrl+Enter`** untuk selesai cepat, **`Enter`** untuk baris baru, dan **`Esc`** untuk menutup editor sementara semua perubahan tampil langsung di grafik.

### 🔄 Diubah (Changed)
- **Tampilan & Navigasi Pengaturan Dibenahi Total:**
  - 12 tab Pengaturan kini tersusun rapi dalam 4 kelompok jelas (**Workspace**, **Notifikasi & Ekspor**, **Konektivitas & AI**, dan **Sistem**) dengan ukuran jendela yang stabil dan tombol *Selesai* ganda yang dihilangkan (karena semua perubahan sudah tersimpan otomatis).
  - Pengaturan **Tipografi** kini menjadi sub-tab di dalam **Tampilan** bersama galeri tema dan studio palet warna agar lebih ringkas dan cepat dinavigasi.
  - Tampilan seluruh tab Pengaturan kini seragam, lebih bersih, bebas duplikasi kontrol (Snapshot, Watermark, dan Timeframe), serta lebih enak dibaca baik di tema gelap maupun tema terang.
  - Akses deep-link ke pengaturan broker kini langsung mengarah tepat ke bagian yang dituju, label kontrol diselaraskan, dan aksesibilitas navigasi keyboard diperbaiki.
- **Cloud Alert Relay v1.1.0 Jauh Lebih Hemat Kuota Gratis Cloudflare KV:**
  - Status relay kini disatukan dalam satu penyimpanan efisien sehingga pemantauan harga setiap 1 menit sepanjang jam tanpa alert terpicu hanya menulis data *baseline* dan detak berkala tiap 30 menit (jauh di bawah batas harian paket gratis Cloudflare).
  - Pengguna relay versi lama akan otomatis dimigrasikan secara transparan tanpa kehilangan daftar alert yang sudah tersimpan.
- **Bilah Objek Gambar Lebih Ringkas & Selaras dengan Tema Aplikasi:**
  - Menghilangkan duplikasi tombol teks di pojok kanan atas dan menyelaraskan warna bilah melayang objek gambar dengan token tema **trawangan** di seluruh 37 preset tema, termasuk tema terang.

### 🐛 Diperbaiki (Fixed)
- **Label Teks Gambar Kini Presisi & Tidak Hilang Saat Grafik Digeser:**
  - Memperbaiki posisi label pada garis mendatar, sinar mendatar, garis vertikal, dan garis silang agar selalu mengikuti bidang pandang grafik saat digeser (*pan*) atau diubah ukurannya.
  - Mengatasi masalah huruf pada kanvas yang kadang tidak mengikuti jenis font pilihan pengguna, teks pada kotak yang luber keluar batas, serta isi teks pada *Template Gambar* yang sebelumnya belum otomatis diterapkan dan ditampilkan pada pratinjau.
  - Menyelaraskan pratinjau teks di panel **Layers** serta memperbaiki kontras, fokus keyboard, dan batas bingkai label agar tetap tajam di semua tema.
- **Deteksi Alert `Crossing Up / Down` pada Cloud Relay Lebih Akurat:**
  - Menggunakan pelacakan perpindahan sisi harga agar alert berfrekuensi *setiap kali* tetap akurat saat harga turun melewati target lalu menembus naik kembali, dan otomatis mereset patokan ketika target atau kondisi alert diubah.

## [0.78.0] - 2026-12-26

### 🚀 Ditambahkan (Added)
- **Cloud Alert Relay 24/7 via Telegram (Opsional, Gratis):**
  - Kini Anda bisa menghubungkan **trawangan** ke *Cloudflare Worker* pribadi (paket gratis) agar **Price Alert horizontal** tetap dipantau setiap 1 menit dan dikirim ke **Telegram** meskipun laptop sedang mati atau aplikasi ditutup.
  - Kode *Worker* siap pakai sudah tersedia langsung di menu **Pengaturan → Umum** lewat tombol **Salin Kode Worker (.js)**, **Unduh .js**, dan pratinjau kode — tanpa perlu membuka repositori. Tersedia pula tombol **Panduan Setup Cloudflare & Telegram 24/7** dengan langkah klik-per-klik berbahasa Indonesia, badge status **Tersinkron**, tombol **Tes Koneksi & Tes Telegram**, serta sinkronisasi otomatis status alert yang sudah terpicu di cloud saat aplikasi kembali dibuka.
- **Kustomisasi Tipografi Teks pada Objek Gambar & Dukungan AI/MCP:**
  - Bilah objek gambar yang dipilih kini lebih ringkas dengan tombol **Teks** terpadu untuk mengatur ukuran huruf (*Tiny*, *Small*, *Normal*, *Large*, *Huge*), tebal (**Bold**), miring (*Italic*), warna teks, serta warna latar, transparansi, dan garis tepi pada bentuk kotak/label (seperti *Rectangle*, *Callout*, dan *Note*).
  - Gaya tipografi teks ikut tersimpan di dalam **Template Gambar** dan dapat diatur langsung lewat **Rembug (AI Chat)** maupun jembatan **MCP** saat membuat atau memperbarui gambar grafik.
- **Peringatan Kondisi Terlewati pada Modal Buat Alert:**
  - Saat membuat alert dengan kondisi *lebih besar dari* atau *lebih kecil dari* yang sudah terlewati oleh harga pasar saat ini, jendela pembuatan alert kini menampilkan banner peringatan agar Anda tidak salah pasang target.

### 🔄 Diubah (Changed)
- **Bilah Objek Terpilih Lebih Ringkas & Tidak Menumpuk:**
  - Menghapus duplikasi tombol teks dan memindahkan posisi bilah objek terpilih ke kanan atas grafik agar tidak menutupi baris harga OHLC maupun bilah alat bawaan grafik.
- **Dokumentasi, README, & Halaman Web Diperbarui:**
  - Menambahkan panduan lengkap pemula untuk *Cloud Alert Relay 24/7* (lengkap dengan alur kerja pengecekan harga tiap 1 menit dan pemecahan masalah umum) serta menyoroti fitur *Alert Engine & Cloud Relay 24/7* di README (Indonesia, Inggris, Jawa) dan halaman utama proyek.

### 🐛 Diperbaiki (Fixed)
- **Alert Crossing Tidak Lagi Memicu Sinyal Palsu & Terisolasi per Bursa:**
  - Kondisi persilangan harga (*crossing*, *crossing up/down*, *above/below*) kini selalu menunggu harga patokan awal sebelum mengevaluasi tembusan, sehingga tidak lagi langsung berbunyi saat aplikasi baru dibuka, dimuat ulang, atau alert baru dibuat.
  - Evaluasi alert kini terisolasi per bursa dan simbol (termasuk kontrak perpetual `.P`), sehingga lonjakan harga di satu bursa tidak pernah memicu alert milik bursa lain.
  - Evaluasi alert otomatis dijeda sementara saat Anda menyeret garis target di grafik agar tidak terpicu sebelum dilepas.
- **Alert Berfrekuensi `Setiap Kali` Tetap Aktif & Bisa Terpicu Ulang:**
  - Memperbaiki bug yang sebelumnya membuat alert berfrekuensi *every time* berpindah ke riwayat terpicu, berhenti dievaluasi lokal, dan berhenti tersinkronisasi ke Cloud Relay setelah terpicu sekali.
- **Pane Gabungan Indikator Tidak Lagi Pecah Sendiri:**
  - Tata letak panel indikator gabungan (seperti *Stochastic* + *Quarterly Theory*) kini tetap terjaga saat aplikasi dibuka ulang, berpindah ruang kerja, mengganti simbol/timeframe, atau menyembunyikan/menampilkan indikator.
- **Koneksi Sinkronisasi Cloud Relay Lebih Andal di Linux Desktop:**
  - Permintaan koneksi dan sinkronisasi ke *Cloudflare Worker* kini melewati jalur jaringan native aplikasi sehingga tidak lagi gagal dengan pesan `Load failed`, sekaligus membersihkan pesan error lama secara otomatis setelah pengujian koneksi berhasil.
- **Tampilan Mode Pengembangan Lebih Stabil:**
  - Memperbaiki kendala pemuatan gaya antarmuka yang sempat membuat layar aplikasi tidak rapi saat dijalankan di mode pengembangan.

## [0.77.0] - 2026-12-23

### 🚀 Ditambahkan (Added)
- **Penyedia Data Pasar Baru: Bitunix CFD (TradFi):**
  - Kini Anda dapat memantau **70 instrumen TradFi CFD dari Bitunix** langsung tanpa API key, mencakup **49 pasangan Forex** (*Major*, *Minor*, & *Exotic*), **4 Logam Mulia** (`XAUUSD`, `XAGUSD`, `XPTUSD`, `XPDUSD`), **11 Indeks Global** (`US30USD`, `US500USD`, `NAS100USD`, `GER40EUR`, `FRA40EUR`, `UK100GBP`, `HK50HKD`, `JPN225JPY`, `US2000USD`, `ESP35EUR`, `SWI20CHF`), dan **6 Komoditas** (`USOILUSD`, `UKOILUSD`, `NGUSD`, `COCOAUSD`, `COFFEEUSD`, `COTTONUSD`), ditambah pencarian dinamis untuk instrumen di luar katalog.
  - Pencarian simbol juga mengenali nama populer tanpa akhiran mata uang seperti `US30`, `SPX500`, `NAS100`, dan `USOIL`.
  - Terisolasi penuh dari pasar *Futures* (`.P`) dan *Spot* Bitunix sehingga coretan kanvas, daftar pantau, dan penamaan simbol tidak pernah saling tertukar.
- **Saklar Kuotasi `BID | ASK` & Live Spread di Header:**
  - Saat membuka grafik **Bitunix CFD**, tombol ringkas **`BID | ASK`** otomatis muncul tepat di sebelah label venue untuk berpindah sisi harga *candlestick* secara instan tanpa menghapus coretan Anda.
  - Arahkan kursor ke tombol tersebut untuk melihat harga **Bid**, **Ask**, dan selisih **Spread** secara langsung. Pilihan sisi harga juga ikut tersimpan otomatis pada masing-masing ruang kerja.
- **Streaming *Tick-by-Tick* Real-Time & Fallback Otomatis:**
  - Pergerakan harga dan *candlestick* Bitunix CFD kini diperbarui secara *real-time tick-by-tick* langsung dari jalur *WebSocket* publik tanpa perlu masuk akun, dan otomatis beralih ke pembaruan berkala yang hemat jaringan bila koneksi terputus, jeda saat jendela disembunyikan, serta tenang tanpa peringatan palsu ketika pasar akhir pekan tutup.
- **Dukungan Grafik Formula Sintetis & Pengamanan Read-Only:**
  - Instrumen Bitunix CFD kini dapat dipakai langsung pada **Grafik Formula Sintetis** menggunakan awalan `BITUNIX_CFD:` maupun `BITUNIX-CFD:` (contoh: `BITUNIX:BTCUSDT.P / BITUNIX_CFD:XAUUSD`).
  - Sesuai sifat data pasar ini, eksekusi order manual dinonaktifkan secara aman (mode *Read-Only*) dan telemetri derivatif (*Funding Rate*/*Open Interest*) tidak dijalankan.

### 🐛 Diperbaiki (Fixed)
- **Hitung Mundur Penutupan Lilin (*Countdown Timer*) pada Bitunix CFD:**
  - Memperbaiki satuan waktu pada *candle* Bitunix CFD sehingga hitung mundur penutupan lilin pada sumbu harga kini tampil dan berdetak akurat seperti penyedia data lainnya.
- **Stabilitas Pergantian Simbol & Sisi Kuotasi CFD:**
  - Membersihkan nilai *spread* sebelumnya saat berpindah simbol agar tidak menampilkan harga lama, menjaga *timeframe* masing-masing panel pada tata letak multi-grafik saat mengganti `BID`/`ASK`, serta mempertahankan *spread* terakhir bila pembacaan harga `Ask` sempat tersendat.

## [0.76.0] - 2026-12-23

### 🚀 Ditambahkan (Added)
- **Grafik Persamaan Matematika (*Synthetic Formula Chart*):**
  - Kini Anda dapat mengetik persamaan matematika antar-simbol langsung di kolom pencarian (`Ctrl+K`) lalu menekan **Enter** untuk memplot grafik *candlestick* maupun garis interaktif secara instan — mendukung rasio lintas aset (`BTC/XAU`, `AAPL/VIX`, `GLD/BTCUSD`), *spread* (`SOL - ETH*0.05`), hingga *basket* bertanda kurung (`(AAPL + GOOGL + AMZN + FB)^4`) serta awalan bursa eksplisit seperti `BINANCE:BTCUSDT / YAHOO:GC=F`.
  - Dilengkapi tombol **`fx`** di kolom pencarian untuk membuka bilah bantu operator cepat dan preset populer, kartu pratinjau langsung lengkap dengan petunjuk validasi saat mengetik, badge **`fx`** di *header* grafik beserta rincian harga tiap komponen saat disorot, serta klik langsung pada judul formula untuk mengedit persamaan dalam hitungan detik.
  - Tetap mendukung *timeframe switching*, indikator *Pine Script*, coretan terisolasi per formula, *watchlist*, penyimpanan ruang kerja, dan peringatan harga lokal — sambil otomatis menonaktifkan eksekusi order manual, telemetri derivatif, serta volume sintetis agar analisis tetap aman dan bersih.
  - Saat menggabungkan aset kripto 24/7 dengan instrumen jam bursa (saham, emas, indeks), sistem otomatis menyelaraskan waktu dan menahan harga penutupan terakhir selama pasar tutup sehingga grafik rasio tetap mulus tanpa celah.
- **Katalog Lengkap Bitunix (Futures Kripto, TradFi Perpetual & Spot):**
  - Pencarian simbol Bitunix kini memuat katalog pasar langsung secara dinamis — mencakup ratusan kontrak *Futures Perpetual* kripto serta aset *TradFi* (emas `XAUUSDT.P`, perak, saham AS `NVDAUSDT.P`, ETF `QQQUSDT.P`/`SPYUSDT.P`), dan pasangan *Spot* termasuk kuotasi `USDC` (`BTCUSDC`, `ETHUSDC`) maupun `USDT` dengan presisi angka harga yang sesuai bursa.
  - Anda dapat menyimpan dan memantau pasangan *Futures* maupun *Spot* Bitunix bersamaan dalam satu daftar pantau; telemetri *Funding Rate* dan *Open Interest* hanya berjalan untuk kontrak perpetual (`.P`).
- **Pintasan & Memori Bilah Alat Favorit (`Alt+Shift+F`):**
  - Kini tersedia pintasan keyboard **`Alt+Shift+F`** untuk menampilkan atau menyembunyikan *Bilah Alat Favorit* melayang tanpa bentrok dengan tombol Fibonacci (`Alt+F`). Status tampil/sembunyi ikut tersimpan otomatis antar-sesi, dan bila daftar favorit masih kosong aplikasi akan menampilkan pemberitahuan singkat untuk menyematkan alat lewat ikon bintang.
- **Pemulihan Otomatis Tampilan Linux WebKit:**
  - Aplikasi desktop di Linux kini dilengkapi mekanisme pemulihan otomatis ketika mesin tampilan *WebKit* mengalami gangguan mendadak agar sesi kerja trader lebih tangguh.

### 🔄 Diubah (Changed)
- **Aplikasi Lebih Ringan, Cepat, & Hemat Memori:**
  - Memperbarui arsitektur muat komponen secara bertahap, merapikan jadwal pengingat waktu di antarmuka, menyederhanakan dependensi, serta mengoptimalkan penyimpanan riwayat *candle* dan basis data lokal agar waktu buka aplikasi, perpindahan simbol, dan penggunaan memori lebih efisien.
- **Audit Paritas Pintasan Alat Gambar:**
  - Menyelaraskan seluruh label pintasan pada bilah alat gambar dengan fungsi keyboard yang benar-benar aktif (`Measure` di `Alt+M`, `Rectangle` di `Alt+B`, serta membersihkan label bentrok pada `Trend Line`, `Horizontal Ray`, `Cross Line`, `Arrow`, dan `Text Note`).
- **Keamanan Log Telegram:**
  - Menyaring token bot Telegram dari catatan log diagnostik sehingga rahasia bot Anda tidak pernah tercatat dalam teks biasa.

### 🐛 Diperbaiki (Fixed)
- **Status Sembunyi Indikator (Ikon Mata) Kini Tersimpan di Ruang Kerja:**
  - Memperbaiki masalah ketika indikator yang disembunyikan lewat ikon mata di grafik maupun panel *Object Tree*, *Native Volume Overlay*, atau tombol sembunyikan massal kembali muncul sendiri setelah aplikasi dibuka ulang atau berpindah ruang kerja.
  - Perubahan visibilitas kini juga tersinkronisasi penuh pada mode multi-grafik serta tetap akurat ketika terdapat dua indikator dengan judul yang sama (misalnya dua *EMA*).

## [0.75.0] - 2026-12-21

### 🚀 Ditambahkan (Added)
- **Skrip Bantu CLI untuk *Local MCP Bridge*:**
  - Kini tersedia skrip bantu baris perintah siap pakai untuk memanggil fitur baca maupun mutasi *Local MCP Bridge* secara langsung dari terminal atau alur otomatisasi lokal dengan lebih praktis.

### 🔄 Diubah (Changed)
- **Peningkatan Keamanan Penyimpanan Kredensial Broker:**
  - Seluruh rahasia akun pada *Opt-In Execution Bridge* (Binance, Bitunix, dan jembatan lokal MT5) kini dilindungi enkripsi terautentikasi modern yang setara dengan brankas kunci **Rembug**. Kredensial lama yang sudah tersimpan tetap terbaca otomatis tanpa perlu diisi ulang, dan otomatis diperbarui ke format keamanan terbaru saat Anda menyimpannya kembali.
- **Perilaku *Local MCP Bridge*, **Rembug**, & *Snapshot* Lebih Konsisten:**
  - Validasi parameter, batas izin mutasi, serta penandaan sumber aksi AI kini disatukan agar respons antara asisten eksternal dan **Rembug** selalu selaras.
  - Jalur *Quick Snapshot* (`Ctrl+Shift+S`) dan jendela **Pratinjau Snapshot** kini berbagi satu mekanisme perakitan opsi sehingga warna tema kanvas, zona waktu, watermark, dan *Trade Plan* aktif selalu tampil identik di kedua jalur.
  - Fondasi internal **Rembug**, pengendali tampilan dan skala grafik, serta editor warna tema dirapikan agar lebih mudah dirawat dan lebih stabil tanpa menambah ukuran aplikasi maupun dependensi baru.

### 🐛 Diperbaiki (Fixed)
- **Hitung Mundur (*Countdown*) Skala Harga Saat Awal Dibuka:**
  - Memperbaiki kondisi ketika opsi hitung mundur penutupan *candle* sudah diaktifkan sejak awal namun sempat tampil nonaktif pada sel grafik yang baru dimuat.

## [0.74.0] - 2026-12-20

### 🚀 Ditambahkan (Added)
- **Rembug — Ruang Diskusi AI di Dalam Aplikasi (BYOM / BYOK):**
  - Kini Anda dapat berdiskusi langsung mengenai grafik, struktur pasar, strategi, maupun kode *Pine Script* lewat tab **Rembug** di dock kanan tanpa harus membuka aplikasi luar, tanpa server perantara, dan tanpa biaya langganan tambahan.
  - **Dukung Model Lokal & Cloud Bebas Pilih:** Tersedia 10 preset 1-klik untuk **Ollama**, **LM Studio**, **llama.cpp**, **OpenRouter**, **DeepSeek**, **Groq**, **OpenAI**, **Anthropic Claude** (dengan *Prompt Caching* otomatis agar hemat biaya), **Google Gemini**, maupun endpoint kustom. Seluruh API key disimpan terenkripsi lokal di perangkat Anda dengan peringatan keamanan eksplisit untuk URL publik tanpa enkripsi TLS.
  - **5 Persona Bawaan + Persona Kustom:** Ganti model kapan saja di tengah percakapan tanpa mengubah karakter analis (**Kresna** sebagai bawaan, **Titen**, **Bedah**, **Cangkruk**, dan **Bagong**), atau buat serta duplikasi persona sesuai gaya analisa Anda.
  - **Vision Privat & 8 Perintah `/slash` Cepat:** Lampirkan tangkapan layar grafik bersih (tanpa watermark profil) atau unggah/tempel gambar langsung ke kotak pesan (maksimal 3 gambar per pesan). Ketik `/` untuk menjalankan `/analyze`, `/review-plan`, `/audit-strategy`, `/macro-risk`, `/review-pine`, `/visual-audit` (otomatis melampirkan snapshot grafik), `/annotate`, `/build-plan`, atau buat perintah `/slash` buatan sendiri.
  - **Kontrol Mutasi Kanvas Bertahap (`RO` / `ASK` / `AUTO`):** Kebijakan izin **Rembug** terpisah penuh dari *Local MCP Bridge*. Secara bawaan setiap aksi gambar, *Trade Plan*, atau *Price Alert* tampil dulu dalam kartu konfirmasi *batch* lengkap dengan kotak centang per aksi, tombol tolak, dan perlindungan mutlak atas coretan manual trader maupun akses order broker.
  - **Kartu Aksi Aman (Plan & Pine Editor):** Setup *Trade Plan* yang terdeteksi dapat langsung dipratinjau di **Tab Plan (Preview)** tanpa mengacak kanvas. Blok kode *Pine Script* dilengkapi tombol **Uji Dry-Run** dan **Buka di Pine Editor** sebagai draf baru aman dengan tombol 1-klik untuk kembali ke skrip sebelumnya.
  - **Pencarian Riwayat, Ekspor Markdown & Metrik Token:** Cari percakapan lama berdasarkan judul, simbol, maupun isi pesan; salin atau ekspor seluruh riwayat ke berkas Markdown rapi (lengkap dengan bagian proses berpikir dan ringkasan *tool* terlipat); pantau pemakaian token serta rasio *cache hit* per pesan maupun per percakapan; serta jaga model lokal 8K-16K tetap lancar lewat pemadatan skema dan konteks otomatis yang tidak menghapus riwayat tersimpan.
  - **Utilitas Percakapan & Pembersihan Terpisah:** Tersedia tombol **Salin Pesan** pada setiap jawaban dan **Ulangi (Regenerate)** pada jawaban terakhir (memakai model, persona, serta mode izin yang sedang aktif). Panel *Object Tree* dan notifikasi kini menyediakan dua tombol terpisah: **Bersihkan Coretan Rembug** dan **Bersihkan Semua AI**.

### 🔄 Diubah (Changed)
- **Pembaruan Dokumentasi & Halaman Pengenalan:**
  - Memperbarui dokumentasi dalam tiga bahasa (Inggris, Indonesia, dan Jawa Arekan) serta halaman web resmi dengan bagian fitur **Rembug** dan FAQ perbandingan antara **Rembug** dan *Local MCP Bridge*.

### 🐛 Diperbaiki (Fixed)
- **Perlindungan Coretan & Trade Plan Manual:**
  - Menutup celah yang sebelumnya memungkinkan agen AI mengubah atau menghapus *Trade Plan* manual milik pengguna, serta memperjelas pesan penolakan antara karya manual dan karya agen AI lain (`[MCP]` vs `[Rembug]`).
- **Riwayat Pemanggilan Tool Lintas Giliran:**
  - Memastikan riwayat pemanggilan *tool* dan alur berpikir model tersimpan dan dikirim ulang dengan benar pada percakapan panjang multi-giliran.

## [0.73.0] - 2026-12-18

### 🚀 Ditambahkan (Added)
- **Local MCP Bridge — Hubungkan AI Agent & Asisten Cerdas ke Terminal (#239 — Usulan: `@artofsurge`):**
  - Kini Anda dapat menghubungkan asisten AI lokal (seperti Claude Desktop, Cursor, maupun Antigravity) langsung ke ruang kerja **trawangan** secara *opt-in* (nonaktif secara bawaan) melalui menu **Pengaturan → MCP**, lengkap dengan tombol salin konfigurasi instan, pengujian koneksi (*self-check*), dan log 20 aktivitas panggilan terbaru.
  - **Akses Baca Data Pasar & Visual Chart (*Read-Only*):** AI dapat membaca data candle OHLCV lintas *timeframe*, konteks simbol dan grafik aktif, daftar indikator terpasang, isi beserta hasil validasi *Pine Script*, daftar *Price Alert*, *Trade Plan Vault*, telemetri derivatif, jadwal event makro, hingga mengambil tangkapan layar grafik untuk analisis visual.
  - **Pembaruan Real-Time Otomatis:** Klien AI yang terhubung otomatis menerima pembaruan saat *candle* baru ditutup, instrumen berganti, atau *alert* maupun *Trade Plan* berubah.
  - **Mode Otonom Opsional (*Izinkan Mutasi*):** Tersedia sakelar terpisah **Izinkan Mutasi** (nonaktif secara bawaan) bagi trader yang ingin mengizinkan AI mengganti simbol/*timeframe*, memasang indikator, menggambar anotasi teknikal, menyusun *Trade Plan*, hingga mengelola *Price Alert* — lengkap dengan perlindungan karya manual, tombol cepat **Undo**, dan tombol **Bersihkan AI** langsung di kanvas.

### 🔄 Diubah (Changed)
- **Pembaruan Dokumentasi & Halaman Pengenalan:**
  - Menyegarkan dokumentasi proyek (termasuk dukungan bahasa Jawa Arekan, Indonesia, dan panduan penggunaan *Local MCP Bridge*) serta halaman web resmi agar selaras dengan kapabilitas baru.

## [0.72.0] - 2026-12-18

### 🚀 Ditambahkan (Added)
- **3 Indikator Bawaan Baru Siap Pakai dengan Palet Ramah Buta Warna (*Blind Mode*):**
  - **Quarterly Theory (SMC Prompt):** Otomatis membuka panel terpisah di bagian bawah grafik untuk menampilkan 5 baris strip siklus kuartal beserta kode fraktalnya dengan palet warna Okabe-Ito (Biru, Amber, Cyan, Magenta), lengkap dengan pembatas sesi New York, *True Opens*, dan *Asia Q1 Range* pada grafik utama.
  - **All-in-One PDH/PDL, FVG/IFVG & Multi-TF VWAP:** Menggabungkan level *Previous Day High/Low*, detektor FVG & Inverse FVG otomatis, serta VWAP harian, mingguan, dan bulanan beserta level hari/minggu/bulan sebelumnya dalam satu indikator.
  - **Stochastic 5,3,3:** Osilator momentum cepat dengan garis `%K` (Biru) dan `%D` (Oranye) serta batas 20/50/80 yang bersih dari konflik merah-hijau.

### 🔄 Diubah (Changed)
- **Palet *Blind Mode* & Zona Premium/Discount Otomatis pada Indikator Bawaan:**
  - **Smart Money Concepts (LuxAlgo)** kini menggunakan palet *Blind Mode* (Biru/Cyan untuk struktur naik dan Oranye/Magenta untuk struktur turun) serta otomatis mengaktifkan **Premium, Equilibrium, dan Discount Zones** sejak pertama kali dipasang ke grafik.
  - **Double EMA 13/21** kini memakai warna Biru dan Oranye termasuk pada area isian (*cloud*) di antara kedua garis rata-rata.

### 🐛 Diperbaiki (Fixed)
- **Angka OHLC Tetap Terbaca pada Candle Bullish Berongga (*Hollow Candles*) & Warna Gelap:**
  - Memperbaiki masalah angka **Open, High, Low, Close** dan persentase perubahan di baris status grafik yang sebelumnya menghilang atau menyatu dengan latar belakang saat memakai gaya *Hollow Candles* atau warna isi lilin gelap; sistem kini otomatis beralih ke warna garis tepi lilin atau warna teks tema yang kontras.
- **Penempatan Panel Bawah Otomatis untuk Indikator Campuran:**
  - Memperbaiki deteksi penempatan panel agar indikator yang berjalan di panel bawah namun ikut menggambar level di grafik utama (seperti *Quarterly Theory*) tetap membuka panel bawahnya sendiri dengan benar.

## [0.71.0] - 2026-12-13

### 🚀 Ditambahkan (Added)
- **Caption Maker Otomatis di Pratinjau Snapshot:**
  - Jendela pratinjau tangkapan layar kini dilengkapi panel **Caption Maker** siap salin untuk dibagikan langsung ke grup Telegram, WhatsApp, Discord, maupun X.
  - Caption otomatis merangkum simbol, arah setup (`LONG`/`SHORT`), timeframe, harga Entry (termasuk `E1`/`E2`), Target TP beserta rasio `R`, Stop Loss, narasi *Trade Thesis* yang dirapikan, serta tagar otomatis termasuk `#NFA #DYOR #DWYOR` — lengkap dengan opsi centang cepat dan kotak teks yang bisa disunting sebelum disalin.
- **Tombol Sembunyikan Per-Plan (*Hide Multi-Plan*) di Menu Plan & Layers:**
  - Setiap pil plan di tab **Preview** (`#1 SHORT`, `#2 LONG`, dst.) maupun di toolbar plan tunggal kini memiliki tombol ikon mata untuk menyembunyikan atau menampilkan kembali visual plan tersebut di grafik (kotak posisi, zona entry, zona konteks, dan label harga) tanpa menghapus data plan maupun riwayatnya.
  - Status visibilitas plan ikut tersinkron dengan panel **Layers**, tersimpan otomatis di ruang kerja, dan plan yang sedang disembunyikan otomatis dilewati saat membuat snapshot; selain itu, pemilih **Pilih Trade Plan** kini tersedia juga di mode Desktop saat ada lebih dari satu plan tampil.

### 🔄 Diubah (Changed)
- **Tata Letak Snapshot Landscape Panel Bawah & Blok Harga Utama Ekstra Besar:**
  - Panel catatan *Trade Plan* pada snapshot orientasi Desktop/Landscape kini ditempatkan **di bawah grafik** selebar penuh grafik dengan pembagian 2 kolom yang seimbang, sehingga tidak ada lagi ruang kosong memanjang di sisi kanan.
  - Ditambahkan blok khusus **Setup Levels** di bagian atas panel tesis (baik Desktop maupun Mobile) untuk menampilkan angka **Entry**, **Stop Loss**, dan **TP1/TP2/dst.** dalam kartu berukuran ekstra besar lengkap dengan persentase jarak dan rasio `R`, sementara teks **Trade Thesis** juga diperbesar agar langsung terbaca jelas.

### 🐛 Diperbaiki (Fixed)
- **Shortcut Alat Hand-Pull (`Shift+H`):**
  - Memperbaiki pintasan alat tangan penggeser grafik (*Hand-Pull*) yang sebelumnya tidak merespons saat ditekan di kanvas. Kini pintasan dipindahkan ke **`Shift+H`** untuk beralih cepat antara mode Hand-Pull dan Kursor, sementara tombol **`H`** tunggal tetap bebas untuk membuka pencarian simbol cepat.

## [0.70.0] - 2026-12-08

### 🚀 Ditambahkan (Added)
- **Pemilih Zona Waktu Interaktif di Bilah Status:**
  - Klik jam di pojok kanan bawah kini membuka menu pilihan 21 zona waktu trading utama yang tersusun berdasarkan selisih UTC lengkap dengan jam *live* 24-jam serta tombol pintas 1-klik **Lokal** dan **UTC**.
  - Sistem kini mendeteksi otomatis pergantian musim panas dan musim dingin (*DST*), sehingga label seperti `EST`/`EDT` (New York), `GMT`/`BST` (London), dan `AEST`/`AEDT` (Sydney) serta offset UTC-nya selalu akurat sesuai tanggal berjalan.

### 🔄 Diubah (Changed)
- **Tampilan Sesi Pasar (*Market Sessions*) Lebih Jelas & Anti Salah Klik:**
  - Daftar kota di popup *Market Sessions* kini bersifat informasional murni sehingga tidak lagi mengubah zona waktu grafik secara tidak sengaja saat diklik, dan diperkaya dengan jam buka–tutup bursa dalam zona waktu grafik aktif serta jam lokal kota bursa.
- **Pengaturan Jam Lebih Ringkas & Seragam 24-Jam:**
  - Dua saklar ganda *Market Sessions* di **Pengaturan → Umum** dilebur menjadi satu tombol tunggal, pilihan *dropdown* zona waktu otomatis menyesuaikan offset *DST* terkini, dan seluruh area waktu (grafik, bilah status, kalender ekonomi, serta stempel waktu snapshot) kini sinkron dalam format 24-jam.

### 🐛 Diperbaiki (Fixed)
- **Sinkronisasi Zona Waktu ke Sumbu Waktu Grafik:**
  - Memperbaiki kendala di mana perubahan zona waktu dari **Pengaturan** maupun bilah status sebelumnya tidak mengubah sumbu waktu horizontal dan label *crosshair* pada grafik; kini seluruh sel grafik langsung menyesuaikan secara instan dan tidak kembali ke UTC saat tema atau tampilan diperbarui.
- **Stabilitas Tooltip & Jam di Bilah Status:**
  - Memperbaiki *error* beruntun saat mengarahkan kursor atau mengganti zona waktu di bilah status yang sebelumnya dapat membanjiri log *error* aplikasi.

## [0.69.0] - 2026-12-07

### 🚀 Ditambahkan (Added)
- **Target Partial TP1 Berbasis Rasio `R` di Pre-Setup Proteksi MetaTrader 5:**
  - Aturan **Partial TP1** kini mendukung pilihan mode **`R`** maupun **Harga** secara konsisten di **Tiket Order**, **Modal Proteksi Posisi/Pending**, serta **Pengaturan Default Pre-Setup MT5** (bawaan `1R` tutup `50%` lot, tersimpan bersama tombol **Simpan sbg Default**).
  - Saat mode `R` dipakai, aplikasi otomatis menampilkan pratinjau harga TP1 secara langsung di panel order, mewajibkan pengisian Stop Loss agar perhitungan `1R` selalu akurat, menampilkan ringkasan `PT 50%@1R` pada badge proteksi, serta menggambar garis overlay Partial TP1 di grafik untuk posisi aktif maupun pending order yang sudah ter-arm.
  - EA Bridge MT5 kini menghitung level Partial TP1 secara dinamis dari harga eksekusi aktual dan jarak risiko posisi sehingga tetap akurat meskipun terjadi *slippage* saat order terjemput *(perlu export & compile ulang EA MT5 di MetaEditor untuk mengaktifkan mode `R` ini)*.
- **Tombol Cepat Tampilkan/Sembunyikan Zona Konteks di Grafik:**
  - Panel pratinjau *Trade Plan* kini dilengkapi tombol **Zona di Chart: Tampil / Sembunyi** untuk menyembunyikan atau memunculkan kembali seluruh kotak zona konteks di grafik dalam satu klik tanpa menghapus kotak posisi maupun alert.

### 🔄 Diubah (Changed)
- **Tata Letak & Tampilan Zona Konteks (*Context Zones*) Lebih Rapi di Grafik:**
  - Kotak zona konteks hasil parser *Trade Plan* kini memanjang ke sisi kanan melewati kotak posisi, ditaruh di lapisan belakang dengan garis putus-putus yang lebih lembut, serta label kecil rata kanan-atas di luar area teks posisi sehingga label `Target`, `Stop`, dan `Entry Zone` selalu bersih terbaca.
  - Zona yang saling bertumpuk tinggi atau duplikat kini otomatis digabung menjadi satu kotak, zona yang bertumpuk penuh dengan kotak `Entry Zone` dilewati otomatis, dan grafik secara bawaan menampilkan maksimal 5 zona kunci paling relevan terhadap area setup.

## [0.68.0] - 2026-12-06

### 🚀 Ditambahkan (Added)
- **Mode Berbagi Mobile Portrait (*Mobile Share Mode*) pada Snapshot Grafik:**
  - Jendela pratinjau snapshot kini menyediakan pilihan orientasi **Desktop** dan **Mobile Portrait** yang dirancang khusus agar rapi dibagikan ke Instagram Story, WhatsApp, Telegram, maupun X tanpa terlihat kekecilan di layar ponsel.
  - Tersedia dua pilihan rasio kartu: **Adaptif** (tinggi kartu memanjang otomatis sehingga seluruh catatan *Trade Plan* terbaca penuh tanpa terpotong) dan **Story 9:16** (rasio layar penuh ponsel dengan ringkasan tesis otomatis agar tetap lega).
  - **Auto-Crop Pintar & Geser/Zoom Manual:** Di mode **Auto-Plan**, area grafik otomatis terpotong rapi di sekitar zona *Trade Plan* aktif (atau candle terbaru) sambil mempertahankan sumbu harga kanan dan sumbu waktu bawah tetap sejajar 1:1. Area potongan dapat digeser maupun di-zoom manual langsung di pratinjau, lengkap dengan tombol **Reset ke Auto** dan opsi **Full Chart**.
  - **Kartu Tesis & Bilah Atribusi Ringkas:** Catatan *Trade Plan* dapat dinyalakan atau dimatikan langsung dari pratinjau Mobile, dipadukan dengan bilah atribusi 2 baris yang menampilkan logo, simbol, timeframe, harga, profil trader, serta stempel waktu WIB secara ringkas.

### 🔄 Diubah (Changed)
- **Konsolidasi Identitas Simbol Lintas Bursa (#271):**
  - Penamaan dan pencocokan simbol di seluruh aplikasi (Watchlist, Pencarian Simbol, Alert, Tiket Order, dan Overlay Grafik) kini memakai aturan tunggal yang seragam untuk Binance, Bybit, Hyperliquid, Indodax, Dukascopy, maupun MetaTrader 5, sehingga tidak lagi terjadi perbedaan format saat berpindah antar bursa.
- **Pembaruan Arsitektur Eksekusi Broker Binance, Bitunix, & MetaTrader 5 (#272, #278–#283):**
  - Seluruh jalur eksekusi broker — mulai dari verifikasi akun, penempatan dan pembatalan order, tutup posisi (*Close* & *Close All*), ubah SL/TP dan pending order, *Partial TP/SL*, riwayat transaksi, hingga perintah khusus EA MT5 — kini dipisahkan dan diselaraskan per broker agar lebih stabil, mudah dirawat, dan konsisten dalam melaporkan kemampuan tiap bursa.
- **Penyempurnaan Pengelolaan Ruang Kerja, Aksi Broker, & Pencarian Simbol (#273–#277):**
  - Pengelolaan sesi ruang kerja, perpindahan simbol dan timeframe aktif (termasuk penyimpanan gambar otomatis saat ganti aset), sinkronisasi panel multi-chart dan *Bar Replay*, penyusunan draf proteksi posisi di seluruh panel trading, serta mesin pencarian simbol lintas bursa kini ditata ulang agar transisi antar panel, aset, dan broker berjalan lebih mulus dan minim regresi.

### 🐛 Diperbaiki (Fixed)
- **Peringatan Tegas Saat Memasang Stop Loss / Take Profit di Order Awal Binance (#279):**
  - Memperbaiki kendala di mana nilai Stop Loss atau Take Profit yang diisi saat mengirim order awal Binance sebelumnya terabaikan diam-diam; aplikasi kini langsung menampilkan pesan peringatan yang jelas jika bursa belum mendukung parameter tersebut pada order awal agar proteksi risiko trader tidak pernah terlewat.

## [0.67.0] - 2026-12-05

### 🚀 Ditambahkan (Added)
- **Mode Skala Harga Saja (`Scale Price Only` / `Alt + P`) & Pengaman Anti-Gepeng Grafik:**
  - Grafik candlestick utama kini secara bawaan menggunakan mode **Skala Harga Saja**, sehingga skala vertikal di sumbu kanan selalu fokus pada tinggi-rendah candlestick dan tidak lagi tertekan gepeng ketika memakai indikator ramai gambar (seperti SMC, FVG, PDH/PDL, atau Multi-TF VWAP).
  - Tersedia tiga cara cepat untuk menyalakan atau mematikan mode ini kapan saja: tombol ringkas **`P`** di pojok kanan bawah sumbu harga (muncul satu baris bersama **`A`** dan **`L`** saat kursor diarahkan ke sumbu kanan), opsi **Skala Harga Saja** di menu klik kanan grafik, serta pintasan keyboard **`Alt + P`**.
  - Saat mode dimatikan agar indikator ikut dihitung ke sumbu harga, pengaman pintar otomatis tetap menyaring nilai nyasar (seperti angka `0` atau level historis yang terlalu jauh) agar candlestick tetap mudah dibaca.
  - Pengaturan ini tersimpan per panel di ruang kerja, tetap bertahan saat melakukan *Reset Skala* (`Alt + Z` / `F` / klik ganda sumbu harga), pindah timeframe, atau ganti aset, serta otomatis mengaktifkan kembali skala otomatis begitu dinyalakan setelah menarik sumbu kanan secara manual.

### 🐛 Diperbaiki (Fixed)
- **Penyimpanan Penggabungan & Susunan Pane Indikator di Ruang Kerja:**
  - Memperbaiki kendala saat ruang kerja dimuat ulang di mana indikator yang digabungkan ke satu panel bawah (misalnya *Quarterly Theory* yang digabungkan ke *Stochastic*) sebelumnya terpecah kembali menjadi panel terpisah.
  - Ruang kerja kini menyimpan dan memulihkan secara utuh seluruh susunan panel indikator — termasuk indikator yang digabungkan beserta skala utamanya, pemindahan indikator ke atau dari grafik utama, urutan panel atas-ke-bawah, tinggi panel, serta kondisi terlipat.
  - Susunan panel indikator yang digabungkan juga kini ikut terbawa utuh saat menambah tampilan multi-chart, berpindah kembali ke tampilan 1 grafik, maupun tersinkronisasi langsung antar panel ketika **Sync Indicators** aktif.

## [0.66.0] - 2026-12-04

### 🚀 Ditambahkan (Added)
- **Panel Diagnostik & Log Runtime Lokal (`Terminal Logs` / `Ctrl + \``):**
  - Laci log bawah kini dilengkapi filter kategori (**Semua**, **Error**, **Warn**, **Info**, dan **Log Disk**), penanda jumlah error aktif langsung di bilah status bawah, serta rincian jejak klik dan aksi terakhir untuk memudahkan pelaporan kendala ke pengembang.
  - Tersedia tombol **Salin Diagnostik** (menyertakan konteks simbol, timeframe, broker aktif, riwayat interaksi terakhir, dan catatan log yang sudah tersaring dari informasi sensitif seperti kunci API), tombol **Folder Log** untuk membuka berkas log lokal harian secara langsung, dan tombol **Bersihkan**.
  - Aplikasi desktop otomatis menyimpan catatan error, peringatan konsol, maupun crash tak terduga (termasuk sejak awal aplikasi mulai dimuat) ke folder log lokal dengan rotasi berkas otomatis agar tidak memenuhi penyimpanan.

### 🐛 Diperbaiki (Fixed)
- **Eliminasi Peringatan Konsol Berulang & Auto-Save Ruang Kerja Berlebih:**
  - Memperbaiki cara aplikasi membandingkan perubahan daftar Trading Plan, posisi kartu tesis, dan pratinjau gestur gambar sehingga tidak lagi memicu peringatan konsol berulang maupun proses simpan otomatis ruang kerja yang tidak perlu setiap kali pengguna berinteraksi dengan grafik.
- **Peringatan Palsu Sinkronisasi Crosshair Saat Startup:**
  - Mengatur agar sinkronisasi crosshair diaktifkan tepat setelah panel grafik selesai dibuat, sehingga peringatan palsu saat aplikasi baru dibuka tidak lagi muncul sementara sinkronisasi crosshair multi-chart tetap berjalan normal.

## [0.65.1] - 2026-12-04

### 🐛 Diperbaiki (Fixed)
- **Dialog Proteksi Posisi & Pending Order Kini Bisa Diklik Penuh dari Grafik:**
  - Memperbaiki masalah pada dialog pengaturan **Proteksi Posisi Native EA MT5** yang sebelumnya tidak merespons klik tombol, centang opsi, maupun kolom angka ketika dibuka langsung melalui ikon perisai di garis chart (sering menyebabkan klik tembus ke grafik di belakangnya).
  - Memastikan jendela panduan setup EA MT5 juga tampil di lapisan paling depan dan dapat diklik normal saat dibuka langsung dari dalam dialog proteksi.

## [0.65.0] - 2026-12-04

### 🚀 Ditambahkan (Added)
- **Tooltip Pintasan Keyboard Global pada Seluruh Tombol Utama:**
  - Mengarahkan kursor ke tombol aksi utama di Header, Bilah Alat Gambar, Bilah Dock Kanan, Bar Replay, Preset Rentang Waktu, Bar Status, hingga Laci Trading kini menampilkan tooltip melayang bergaya Neo-Quant lengkap dengan tombol pintasan keyboard (jika tersedia).
  - Tooltip muncul halus setelah jeda singkat (180 ms) dan berpindah instan tanpa jeda saat kursor digeser ke tombol sebelah, otomatis menyesuaikan arah agar tidak terpotong tepi layar, serta otomatis dinonaktifkan pada perangkat layar sentuh.
- **Pre-Setup Proteksi Auto-BEP & Trailing Stop Sebelum Order Terisi (`ARMED`) + Mode `R` (EA MT5 v2.12):**
  - Saat menyusun order **Pending (Limit/Stop)** maupun **Market** di MetaTrader 5, trader kini bisa langsung mengatur aturan **Auto-BEP** dan **Trailing Stop** sebelum entry tersentuh. Aturan akan siaga dengan badge **`ARMED`** dan otomatis aktif menghitung `1R` dari harga eksekusi aktual begitu order terisi, bahkan ketika aplikasi Trawangan sedang ditutup.
  - **Opsi Satuan `R` pada Trailing Stop:** Baik titik aktivasi maupun jarak Trailing Stop kini dapat dipilih dalam satuan **`R`** (kelipatan risiko) selain **Points**, lengkap dengan pratinjau estimasi harga pemicu secara langsung dan validasi wajib isi Stop Loss saat memakai mode `R`.
  - **Preset Default Pre-Setup di Pengaturan & Tiket Order:** Tersedia pengaturan Default Pre-Setup Proteksi MT5 beserta sakelar **Auto-Terapkan** di Pengaturan Broker maupun langsung di Tiket Order Manual, termasuk tombol **Simpan sebagai Default** dalam satu klik.
  - **Garis Referensi Trigger di Grafik & Deteksi Versi EA MT5:** Garis putus-putus pemicu BEP dan awal Trailing kini tampil langsung di grafik saat menyusun draft order, mengedit modal proteksi, atau mengarahkan kursor ke badge perisai proteksi pada posisi/pending order. Aplikasi juga otomatis memberi peringatan pembaruan jika EA MT5 yang terpasang masih di bawah versi **v2.12**.

### 🔄 Diubah (Changed)
- **Penyesuaian Pintasan Siklus Rentang Waktu Grafik (`Alt + G`):**
  - Pintasan untuk berpindah preset rentang waktu grafik (`1D`, `5D`, `1M`, dst.) dipindahkan dari `Alt + R` ke **`Alt + G`** agar tidak lagi bentrok dengan pintasan **Bar Replay** (`Alt + R`).

### 🐛 Diperbaiki (Fixed)
- **Stabilitas Form Tiket Order Manual & Modal Proteksi:**
  - Memperbaiki galat runtime yang sebelumnya dapat muncul saat membuka Tiket Order Manual atau mengubah kolom Stop Loss/Take Profit tertentu, serta memastikan pratinjau garis proteksi antar panel tidak saling menimpa.

## [0.64.0] - 2026-12-04

### 🚀 Ditambahkan (Added)
- **Mode Chart Trading Gaya Bitunix Ultra (Saklar Entire / Partial & Multi-Level TP/SL):**
  - Garis posisi aktif di grafik kini dilengkapi saklar kompak **`E | P`** (*Entire* vs *Partial*) serta handle **`TP↕`** dan **`SL↕`** yang selalu siap ditarik keluar.
  - Di mode **E (Entire)**, menarik dari garis entry langsung memasang atau menggeser Take Profit dan Stop Loss untuk 100% posisi; di mode **P (Partial)**, setiap tarikan membuat level keluar bertahap baru hingga **5 level Partial TP** dan **5 level Partial SL** per posisi di **Bitunix**, **Binance Futures**, maupun **MetaTrader 5**.
  - Mode **E** dan **P** dapat hidup berdampingan pada posisi yang sama (misalnya Stop Loss 100% sebagai jaring pengaman sambil mengambil profit bertahap di beberapa target).
  - Saat melepas tarikan Partial baru atau mengklik garis Partial di grafik, muncul panel ringkas inline untuk memilih porsi (`25%`, `50%`, `75%`, `100%`, atau jumlah manual), melihat estimasi nominal `$` dan rasio `R`, serta opsi **Auto-BEP setelah kena** khusus MT5.
  - Garis pratinjau rencana order (*Draft Preview*) kini juga dapat ditarik langsung keluar untuk memasang TP dan SL sebelum order dikirim.
- **Status Market per Simbol MT5 (`Market Open`, `Close-Only`, & `Market Closed`) + EA MT5 v2.11:**
  - Badge status pasar pada grafik simbol MetaTrader 5 (seperti `XAUUSD`) kini otomatis menampilkan **`Market Closed`** saat akhir pekan atau jeda rollover harian broker, sementara aset kripto 24/7 (seperti `BTCUSD`) tetap **`Market Open`**.
  - Menambahkan perlindungan lembut (*Soft Guard*) beserta estimasi jam buka pasar di Tiket Order, Quick Buy/Sell Bar, Laci Trading Bawah, garis overlay chart, dan Watchlist agar tombol order tidak salah tertekan saat pasar tutup, sementara penyusunan draft dan Kalkulator Risiko tetap dapat digunakan.
  - Pembaruan template **EA MT5 v2.11** dengan laporan status sesi pasar per simbol dan eksekusi otomatis multi-level Partial TP/SL native di MetaTrader 5.

### 🐛 Diperbaiki (Fixed)
- **Tarikan Garis TP/SL Lebih Mulus & Tidak Melompat Balik:**
  - Memperbaiki masalah saat menarik garis TP/SL di grafik yang sebelumnya patah-patah dan membuat kanvas grafik ikut terseret.
  - Garis TP, SL, Partial, dan Pending Order kini langsung menetap di harga baru setelah dilepas tanpa berkedip balik ke harga lama selama menunggu balasan broker (dan otomatis kembali jika broker menolak).
  - Menekan `Esc` saat sedang menyeret garis kini membatalkan tarikan dengan bersih, serta tombol tutup posisi (`✕`) di grafik kembali normal untuk Binance dan Bitunix.
- **Pintasan Keyboard Broker (`Alt + Shift + O/P/L/Q/B`):**
  - Memperbaiki bentrokan dengan pintasan `Alt + O`, `Alt + B`, dan `Alt + L` sehingga seluruh pintasan **Broker & Eksekusi** (`Alt + Shift + O/P/L/Q/B`) kini bekerja normal, otomatis menutup modal Pusat Pintasan saat ditekan, dan menampilkan notifikasi bila Execution Bridge belum diaktifkan.

## [0.63.0] - 2026-12-03

### 🚀 Ditambahkan (Added)
- **Trading Visual Langsung di Atas Chart & Panel Cepat Mengambang (Opt-In):**
  - Saat Execution Bridge aktif, posisi terbuka (beserta profit/loss langsung), garis Stop Loss, Take Profit, Pending Order, dan pratinjau rencana order tampil langsung di kanvas grafik lengkap dengan estimasi nominal `$` dan rasio `R`.
  - Seret garis SL, TP, Pending Order, maupun pratinjau entry langsung di grafik dengan bar konfirmasi instan (`Enter` untuk terapkan, `Esc` untuk batal), atau aktifkan mode geser instan dan transaksi satu klik secara terpisah di pengaturan (keduanya nonaktif secara bawaan).
  - Tersedia pula bilah **Quick Buy/Sell** mengambang di area chart (opt-in) yang dapat digeser bebas posisinya dan mengingat lokasi terakhir (klik ganda untuk reset posisi).
- **Kalkulator Risiko Pintar di Tiket Order Manual:**
  - Tiket order kini mendukung 3 mode ukuran posisi: **Lot/Qty Manual**, **Risiko % Saldo**, dan **Risiko Nominal $** yang otomatis menghitung ukuran lot berdasarkan spesifikasi kontrak instrumen aktif.
- **Proteksi Posisi Otomatis Native di EA MT5 (v2.10):**
  - Mendukung **Quick BEP**, **Auto-BEP**, **Trailing Stop** (jarak, step, dan aktivasi), serta **Auto Partial TP** yang berjalan langsung di dalam Expert Advisor MT5 dan tersimpan otomatis, sehingga posisi tetap terlindungi meski aplikasi Trawangan ditutup atau MT5 dimulai ulang.
- **Laci Trading Bawah (*Bottom Trading Drawer*) & Notifikasi Eksekusi:**
  - Panel bawah yang bisa ditarik tinggi-rendahnya menampilkan tab **Posisi Aktif** (dengan aksi cepat BEP, tutup 50%, tutup posisi, atau atur proteksi), **Pending Orders** (dengan tombol ubah langsung), dan **Riwayat Trade** lengkap dengan filter waktu (`Hari Ini`, `7 Hari`, `30 Hari`), total *Realized PnL*, serta *Win Rate*.
  - Dilengkapi notifikasi toast dan suara ketika posisi dibuka, ditutup, atau saat proteksi EA aktif.
- **Kontrol Notifikasi Indikator (Pine Script):**
  - Kini tersedia saklar global **Notifikasi Indikator (Pine Script)** di Pengaturan dan tab Alerts untuk mematikan seluruh toast, suara, notifikasi desktop, Telegram, dan Discord dari indikator secara senyap (riwayat sinyal tetap tercatat) tanpa mengganggu Price Alert.
  - Dapat juga membisukan notifikasi per indikator secara spesifik lewat tombol **Bisukan Indikator** di kartu toast, tab Alerts, maupun tab Objek/Layer.
- **Pintasan Keyboard Broker & Eksekusi:**
  - Tambahan pintasan cepat baru: `Alt + Shift + O` (buka/tutup tab Order), `Alt + Shift + P` (buka/lipat laci trading bawah), `Alt + Shift + L` (tampilkan/sembunyikan garis trading di chart), `Alt + Shift + Q` (tampilkan/sembunyikan bilah Quick Trade), dan `Alt + Shift + B` (buka Pengaturan Broker).

### 🔄 Diubah (Changed)
- **Dukungan Ubah SL/TP & Pending Order di Binance Futures & Bitunix:**
  - Fitur ubah Stop Loss, Take Profit, hapus SL/TP, dan ubah Pending Order (termasuk lewat seret garis di grafik) kini berfungsi merata di Binance Futures, Bitunix, dan MT5.
  - Riwayat trade Binance Futures kini menampilkan volume, harga keluar, dan arah transaksi yang lebih akurat, serta aksi **Tutup Semua Posisi** melaporkan hasil rincian per posisi secara transparan.
- **Tombol Salin URL WebRequest di Panduan Setup MT5:**
  - Panduan setup MT5 kini dilengkapi tombol **Salin** di samping alamat `http://127.0.0.1:<port>` agar lebih praktis ditempel ke pengaturan *Allow WebRequest* MetaTrader 5.

### 🐛 Diperbaiki (Fixed)
- **Sinkronisasi Real-Time Garis Overlay Saat Geser & Zoom Chart:**
  - Memperbaiki garis Trade Plan, Alert, dan Posisi Trading yang sebelumnya tertinggal sejenak saat chart digeser atau di-zoom secara vertikal maupun horizontal; kini seluruh garis mengikuti pergerakan harga secara mulus dan real-time.
- **Perbaikan Input SL/TP Order Manual & Stabilitas Koneksi EA MT5:**
  - Memperbaiki kesalahan yang muncul saat mengisi nilai Stop Loss, Take Profit, atau Leverage pada form Order Manual.
  - Memperbaiki template skrip EA MT5 agar langsung bersih saat dikompilasi di MetaEditor, otomatis menyesuaikan mode pengisian order broker, dan memberi jeda tunggu singkat saat verifikasi koneksi agar detak pertama dari MT5 terbaca tanpa gagal palsu.

## [0.62.0] - 2026-12-01

### 🚀 Ditambahkan (Added)
- **Memori Waktu Pasang Historis pada Riwayat Trade Plan:**
  - Setiap Trade Plan kini otomatis mengingat waktu candle pertama kali dipasang ke chart beserta lebar durasi tiap targetnya.
  - Saat menekan **Proyeksikan** (atau **+ Alert**) pada rencana lama di tab Riwayat, posisi langsung terpasang tepat di tanggal historis aslinya (bahkan saat chart dibuka di timeframe berbeda) dan chart otomatis bergeser ke waktu tersebut untuk memudahkan evaluasi trade lampau.
  - Tombol **Buka di Form** pada Riwayat tetap diperlakukan sebagai rencana baru di waktu sekarang bila ingin memakai ulang susunan level lama.
- **Ekstraksi & Tampilan Rincian Poin Konfluensi (`+1` / `+0`) pada Trade Plan:**
  - Daftar poin rubrik konfluensi (beserta skor `+1`/`+0`, judul, dan penjelasannya) kini otomatis diekstrak dari teks rencana trading dan tampil sebagai checklist visual di tab **Preview**.
  - Tab **Form** dilengkapi editor daftar konfluensi dinamis (tambah/hapus poin, klik untuk ubah `+1`/`+0`, edit judul & catatan) yang otomatis menyinkronkan total skor konfluensi serta tetap utuh saat disalin ke Markdown.
  - Saat export **Snapshot PNG**, rincian konfluensi tampil penuh di mode **Side-Panel** dan tampil ringkas (badge + judul) di mode **Floating Card** agar tidak memenuhi area chart.

### 🔄 Diubah (Changed)
- **Trade Thesis Menggantikan Definisi Setup:**
  - Bagian **Definisi Setup** kini diganti menjadi **Trade Thesis** di tab Preview, Form, hasil salinan Markdown, maupun gambar Snapshot PNG.
  - Catatan dan riwayat lama yang masih memakai label `Definisi` tetap otomatis terbaca sebagai Trade Thesis sehingga tidak ada data lama yang hilang.

### 🐛 Diperbaiki (Fixed)
- **Logo Simbol Kini Muncul di Legend Chart:**
  - Memperbaiki logo aset di sudut kiri atas chart yang sebelumnya hanya menampilkan lingkaran inisial huruf (seperti `BT` pada pair `BTCUSDT.P` Bitunix).
  - Kini seluruh bursa dan kelas aset (kripto, saham, forex, komoditas, dan indeks makro) menampilkan logo simbol aslinya secara konsisten dan tetap aman saat export gambar chart.

## [0.61.0] - 2026-11-30

### 🚀 Ditambahkan (Added)
- **Tombol Edit & Sembunyikan Langsung di Samping Nama Indikator (#263):**
  - Ikon mata (sembunyikan/tampilkan), tombol pengaturan indikator, dan tombol edit skrip Pine (`</>`) kini langsung muncul di samping nama setiap indikator pada chart utama maupun sub-pane bawah tanpa perlu membuka panel kanan terlebih dahulu.
  - Saat santai tampil lembut agar tidak mengganggu pembacaan candlestick, dan langsung jelas saat diarahkan kursor atau dipilih dengan keyboard.
- **Pintasan Cepat `Alt + J` untuk Sembunyikan/Tampilkan Semua Indikator (#265):**
  - Cukup tekan `Alt + J` (atau klik kanan pada chart) untuk menyembunyikan seluruh indikator di chart aktif sekaligus saat ingin melihat pergerakan harga murni, lalu tekan lagi untuk memunculkannya kembali tanpa kehilangan pengaturan indikator.
  - Saat semua indikator sedang disembunyikan, muncul penanda ringkas di bilah status bawah yang bisa diklik untuk langsung memulihkannya.
- **Garis Bantu Diagonal pada Fibo Retracement (#267 — Masukan: `@_imronade`):**
  - Penarikan Fibonacci Retracement kini otomatis menampilkan garis diagonal putus-putus tipis yang menghubungkan titik klik pertama dan titik klik kedua agar posisi jangkar swing terlihat jelas.
  - Bisa dinyalakan atau dimatikan lewat pengaturan objek gambar dan ikut tersimpan di Template Gambar.
- **Garis Tengah `0.5` pada Parallel Channel (#268 — Masukan: `@_imronade`):**
  - Parallel Channel kini otomatis menampilkan garis tengah `0.5` putus-putus tepat di tengah channel untuk memantau area keseimbangan harga.
  - Bisa dinyalakan atau dimatikan lewat pengaturan objek gambar dan ikut tersimpan di Template Gambar.
- **Instalasi macOS via Homebrew Cask & Panduan Gatekeeper:**
  - Pengguna macOS kini bisa menginstal dan memperbarui **trawangan** lebih mudah lewat Homebrew Cask resmi, dilengkapi panduan singkat cara membuka aplikasi apabila muncul peringatan keamanan Gatekeeper di macOS.

### 🐛 Diperbaiki (Fixed)
- **Salin Harga Kini Ringkas & Langsung Siap Tempel ke CEX (#264):**
  - Sebelumnya, fitur *Salin Harga* menyalin angka desimal yang terlalu panjang (contohnya `64.27167321999072` di koin HYPE). Kini harga otomatis dibulatkan sesuai presisi koin yang dibuka (misalnya `64.272`) dalam format angka polos tanpa simbol mata uang atau koma pemisah ribuan, sehingga bisa langsung di-*paste* ke form order bursa.
- **Form Setup Trade Selalu Mengikuti Chart yang Sedang Dibuka (#266):**
  - Memperbaiki kendala simbol pada Form Setup Trade mode buat baru yang terkadang masih terbaca `BTCUSDT` atau `BTCUSDT.P` padahal sedang membuka chart koin lain seperti HYPE.
  - Kini simbol pada mode buat plan baru selalu terkunci otomatis mengikuti chart yang sedang aktif (dan memisahkan antara pasar Spot dan Perpetual `.P` agar tidak saling tertukar), sementara opsi menulis simbol lain secara manual tetap tersedia melalui mode Teks.

## [0.60.1] - 2026-11-30

### 🐛 Diperbaiki (Fixed)
- **Runtime Error `each_key_duplicate` Saat Membuka Panel Alerts & Toast Notifikasi:**
  - Menerapkan deduplikasi `dedupeByKey` pada `activeAlerts`, `triggeredAlerts`, dan `filteredIndicatorAlerts` di `AlertsTab.svelte` serta pada `AlertNotificationToast.svelte` dan daftar toast `+page.svelte` agar alert berulang atau duplikasi ID tidak memicu error Svelte saat membuka panel notifikasi/alert.
  - Menjamin keunikan `id` riwayat alert indikator di `PineAlertBridge.handleAlert` (`pineAlertBridge.ts`) dan menyaring duplikasi ID saat memuat alert dari penyimpanan lokal di `AlertService.init` (`alertService.ts`), dilengkapi unit test regresi pada `tests/eachKeyDeduplication.test.ts`.

## [0.60.0] - 2026-11-29

### 🚀 Ditambahkan (Added)
- **Macro Event Strip Overlay pada Kanvas Grafik:**
  - Menambahkan komponen `MacroEventStripOverlay.svelte` dan modul kalkulasi layout murni `macroEventStripLayout.ts` untuk memproyeksikan jadwal acara makroekonomi ke koordinat pixel X plot dengan *horizontal clustering* (< 18px), kepadatan adaptif (*mini-chip* saat zoom lega vs *dot* solid saat padat), dan *popover* detail yang selalu terjaga di dalam batas viewport plot.
  - Menyinkronkan metrik plot dan penanda timeline melalui pembaruan `priceScaleOverlayController.ts`, `timelineMarksController.ts`, dan `Chart.svelte`, dilengkapi unit test `macroEventStripLayout.test.ts`.
- **Profil Penggunaan Memori Proses Linux:**
  - Menambahkan pembacaan pohon proses Linux (`read_linux_process_tree_memory` untuk `VmRSS` dan `RssAnon` dari `/proc`) pada `src-tauri/src/commands.rs` sehingga telemetri memori aplikasi di `SystemTab.svelte` akurat di lingkungan Linux.
- **Pengelompokan Pencarian Simbol & Koleksi Ikon Bursa Lengkap:**
  - Menambahkan modul `symbolSearchGrouping.ts` (beserta unit test `symbolSearchGrouping.test.ts`) untuk mengelompokkan hasil pencarian instrumen secara terstruktur pada `SymbolSearchModal.svelte`.
  - Menambahkan aset ikon resmi penyedia & bursa (`binance`, `bitunix`, `bybit`, `coinbase`, `dukascopy`, `hyperliquid`, `indodax`, `macro`, `mt5`, `yahoo`) di `static/icons/exchanges/` beserta atribusinya di `attributions.ts`.

### 🔄 Diubah (Changed)
- **Sentralisasi Aksi Context Menu Grafik Vela & Pengaturan:**
  - Mengintegrasikan aksi **Hapus Semua Gambar**, **Hapus Semua Indikator**, dan pintasan **Pengaturan** langsung ke `ChartContextMenu.svelte` dengan perhitungan tinggi menu dinamis, serta mengekstrak manajemen siklus hidup workspace ke `workspaceLifecycle.ts` (terverifikasi lewat `workspaceLifecycle.test.ts` dan `contextMenuAndWatermarkContrast.test.ts`).
- **Pemolesan Konsistensi Tema & Tata Letak UI:**
  - Menyelaraskan tema visual dan kerapatan komponen di `Header.svelte`, `DrawingToolbar.svelte`, `StatusBar.svelte`, `RangePresetBar.svelte`, `TimeframeQuickBar.svelte`, serta menu dropdown header (`ActionsMenu.svelte`, `SnapshotMenu.svelte`, `WorkspaceLayoutMenu.svelte`).

## [0.59.0] - 2026-11-29

### 🚀 Ditambahkan (Added)
- **Integrasi Langsung MT5 Local Bridge Fase 1 & Fase 2 + Tutorial In-App (#237 — Usulan Threads: `@himawan_arga`, `@noahh2384`):**
  - **Fase 1 (Stabilisasi Eksekusi `ADR-0031`):** Menyelaraskan skema JSON `positions` dan `orders` antara `TrawanganMT5Bridge.mq5` (`mt5BridgeAdvisorTemplate.ts`) dan `broker_bridge.rs`, menambahkan kanal ACK nyata (`cmdId` + `tokio::sync::oneshot` + `/mt5-ack`) beserta pesan error asli MT5, melengkapi `OrderExecutionTab.svelte` (tetap *Opt-In* & terpisah dari Trade Plan) dengan **Market + Limit + Stop Order**, **Close Position** penuh & parsial, **Modify SL/TP**, dan auto-refresh live, serta menambahkan dynamic port listener (tanpa hardcode `15555`), *heartbeat staleness guard* (10 detik), parser HTTP `Content-Length`, otorisasi token *fail-closed* constant-time, penolakan `Origin` browser (anti-CSRF/DNS-rebinding), batas koneksi paralel, dan lokalisasi error 3 bahasa (`jv`/`id`/`en`).
  - **Fase 2 (Data Feed Chart & Simbol `MT5:`):** Menambahkan sinkronisasi otomatis simbol MarketWatch MT5 (`/mt5-symbols` → `Mt5Adapter`) ke pencarian `Ctrl+K` sebagai provider `MT5:` (mempertahankan huruf besar/kecil asli simbol broker seperti `MT5:XAUUSDm`), serta feed historis `CopyRates` dan tick real-time `SymbolInfoTick` melalui `Mt5ChartProvider`.
  - **Tutorial In-App Lengkap:** Menambahkan `Mt5SetupTutorialModal.svelte` (3 bahasa `jv`/`id`/`en`) yang memandu instalasi EA di Windows maupun Linux/Wine, konfigurasi `Allow WebRequest`, aktivasi Algo Trading, pencarian simbol `MT5:`, dan pemecahan masalah kode error MT5.
- **Integrasi Bursa Kripto Bybit v5 (#250, #260, #261, #262 — Usulan Threads: `@userid17081945`):**
  - Menambahkan `BybitAdapter` dan `BybitProvider` untuk memuat candle historis serta stream WebSocket publik v5 (`spot` & `linear` Perpetual `.P`), kartu penyedia bawaan Bybit di `Settings -> Feed`, filter pencarian simbol `BYBIT:`, dan dukungan penuh *Exchange-Aware Watchlist*.
- **Sumber Data Gratis Forex & Komoditas (`XAUUSD`) via Dukascopy (#248 — Usulan Threads: `@dimas.tonang`, `@syafi.dzulhilmi`, `@r_rik27`):**
  - Mengintegrasikan **Dukascopy** tanpa API key melalui dekoder `.bi5` murni Rust (`src-tauri/src/dukascopy.rs` berbasis `lzma-rs`) lengkap dengan cache SQLite historis, `DukascopyProvider`, `DukascopyAdapter`, koeksistensi pencarian `XAUUSD` Spot dengan `GC=F` Yahoo Futures, serta atribusi resmi pada `NOTICE`, `attributions.ts`, README, dan landing page.
- **Katalog Lengkap 969 Emiten Saham Indonesia IDX (`.JK`) (#247 — Usulan Threads: `@aryxtc_`, `@gyanaleaa`, `@maujadi_sukses`, `@cuanho.liu`, `@sktnshts`):**
  - Menambahkan `idxCatalog.ts` berisi **969 emiten IDX `.JK`** (termasuk `BBTN` dan emiten lainnya) serta indeks `^JKSE`/`^JKLQ45` dengan *lazy hydration* ringan memori di `SymbolSearchEngine`, fallback dinamis kode 4 huruf `.JK`, paginasi 60 baris di `SymbolSearchModal.svelte`, dan badge jujur `DELAYED 15M`.
- **Dukungan Timeframe Sub-Minute (`1s`, `5s`, `15s`, `30s`) (#251 — Usulan Threads: `@jimskiee`, `@bimaffan`):**
  - Menambahkan interceptor sub-minute untuk **Binance** (Spot native `1s` + `@kline_1s` resample `5s`/`15s`/`30s`, dan Futures `.P` via `aggTrades` + `@aggTrade`) dan **Hyperliquid** (`hyperliquidSubMinuteProvider.ts` via WS `trades`), helper `candleResampler.ts`, grup `"Detik"` di `TimeframeSelector.svelte`, serta pengecualian cache SQLite permanen untuk timeframe `< 1m`.
- **Sistem Drawing Templates Global & Label Teks Otomatis (#246, menggabungkan #240 — Usulan Threads: `@dedecriso` & komunitas Threads `trawangan`):**
  - Menambahkan tabel SQLite global `drawing_templates` (`drawing_templates.rs`, `drawingTemplateService.ts`) per tipe alat gambar untuk menyimpan `style`, `text` (label nama otomatis seperti `"OB 1H"`), dan `props` khusus alat beserta toggle **"Sertakan teks label"** dan opsi **Set as Default** pada 4 titik akses UI (`DrawingTemplatePopover.svelte`, Selected Drawing Action Bar, Toolbar Favorit `DrawingToolbar.svelte`, dan `ChartContextMenu.svelte`).
- **Trendline Alert & Evaluasi Real-Time di Background Alert Engine (#245 — Masukan komunitas Threads `trawangan`):**
  - Menambahkan aksi **Add Alert on Trendline** pada Selected Drawing Action Bar (`Chart.svelte`) dan menu klik kanan (`ChartContextMenu.svelte`), interpolasi garis miring `computeTrendlinePriceAt()` dan evaluasi crossing relatif di `alertService.ts`, sinkronisasi geser/hapus anchor di `chartDrawingController.ts`, serta persistensi kolom trendline di `price_alerts`.
- **Ekspor Data Chart / OHLCV ke `.csv` (#243 — Usulan Threads: `@ojiiiikk2026`):**
  - Menambahkan `chartCsvExportService.ts` dan aksi ekspor CSV pada `SnapshotMenu.svelte` untuk mengunduh data OHLCV candle yang sedang tampil di chart.
- **Distribusi Paket Arch Linux AUR / `.pkg.tar.zst` & `PKGBUILD` (#253 — Usulan Threads: `@haryosencio`, `@sidiqalfi`, `@screenager8`):**
  - Menambahkan `packaging/arch/PKGBUILD.template`, generator `scripts/build-arch-package.mjs` (`PKGBUILD` & `.SRCINFO`), job `package-arch` di `.github/workflows/release.yml`, dukungan `.pkg.tar.zst` di `generate-release-manifests.mjs`, serta dukungan `InstallKind::Pacman` (`pacman -Qo` & `pkexec pacman -U`) pada hybrid updater (`updater.rs`, `updateHelpers.ts`, `AboutTab.svelte`). *(Distribusi Mac App Store dikecualikan sesuai keputusan triage).*
- **Peningkatan Dukungan Indeks Nasdaq & Indikator Bawaan (#249, #241 — Usulan Threads: `@noahh2384`, `@iki_iki0921`):**
  - Menambahkan alias pencarian indeks Nasdaq (`NAS100`, `US100`, `NQ1!`, `NQ=F`) beserta pemetaan ikon (`#249`) serta pencarian multi-token indikator bawaan dan kelengkapan akses Williams Fractals (`#241`).
- **Panduan Instalasi Pemula, FAQ Pine Script v6, FAQ Data Feed & Sikap Local-First SQLite (#254, #255, #256, #257 — Usulan/Pertanyaan Threads: `@wanbes`, `@syahrulsm_`, `@komic.reborn`, `@cuanho.liu`, `@_imronade`, `@bjoe_satriani`, `@the.holy.swing`, `@bamswijay`, `@dadhee_`, `@deadpeak`, `@canismart`, `@aryaprender`, `@rzkjanuarr`, `@achmad.fatkur`, `@bimaffan`, `@joon_hy03`):**
  - Menambahkan panduan instalasi lintas OS yang ramah pemula, FAQ kompatibilitas Pine Script v6, penjelasan transparansi sumber data feed/status delay/batas load bar, serta penegasan arsitektur *local-first* SQLite dan *Zero-Paywall Parity* pada `README.md`, `README.id.md`, dan `README.en.md`.

### 🐛 Diperbaiki (Fixed)
- **Gerbang Validasi & Dry-Run Pine Script v6 + Foreground Indicator Alerts (#234 — Laporan Threads: `@el_fcukinmonster` & komunitas Threads `trawangan`):**
  - Menyatukan tombol **Simpan** dan **Tambah ke Chart** di `PineEditor.svelte` di bawah gerbang validasi wajib (`pineValidationService.ts`: cek sintaks `validator.prepare()` + *runtime dry-run* terhadap sample candle aktif), menambahkan dialog pemeriksaan kode `PineValidationModal.svelte` dengan nomor baris & lompat ke baris, serta memperbaiki singleton `pineRuntimeCoordinator`/`pineAlertBridge`, penekanan banjir alert historis awal, dan menampilkan riwayat + kontrol mute indicator alerts di `AlertsTab.svelte`.
- **Fallback Mirror Publik Binance Spot & Saran DNS Cloudflare (#235, #258, #259 — Laporan Threads: `@ar_zaqi`):**
  - Menambahkan rotasi fallback ke mirror publik resmi Binance (`data-api.binance.vision`, `api1`–`api3.binance.com`) untuk penarikan klines dan ticker 24 jam Spot serta saran pergantian ke DNS Cloudflare (`1.1.1.1`) pada dialog `Feed Connection Guard`.
- **Akurasi Persentase Perubahan Harga Saham Yahoo Finance (#236 — Laporan Threads: `@vanno_di`):**
  - Memprioritaskan `meta.previousClose` (dan fallback close bar harian sebelumnya) dibanding `chartPreviousClose` di `YahooFinanceAdapter` sehingga persentase perubahan harian saham (seperti kasus `MU`) akurat.
- **Koreksi Kalkulasi Durasi Timeframe Detik pada Replay & Drawing Controller (`historicalRange.ts`, `chartDrawingController.ts`, #251):**
  - Memperbaiki parser durasi timeframe berakhiran `'s'` yang sebelumnya keliru dikalikan sebagai menit.

## [0.58.1] - 2026-11-25

### 🐛 Diperbaiki (Fixed)
- **Pengurutan Durasi Timeframe Favorit di Bilah Atas & Pintasan Keyboard (`TimeframeSelector.svelte`, `timeframeAdapter.ts`, `+page.svelte`, #229, #230, #231):**
  - Menambahkan `timeframeToMinutes()`, `sortTimeframes()`, dan `getNextFavoriteTimeframe()` agar daftar timeframe favorit (termasuk timeframe kustom dan pembedaan case-sensitive `m` menit vs `M` bulan) selalu tampil dan dinavigasi melalui pintasan keyboard secara berurutan naik berdasarkan durasi tanpa memerlukan migrasi data tersimpan.
- **Pemetaan Tata Letak Multi-Chart 2 Horisontal & 2 Vertikal (`workspaceLayoutMeta.ts`, `WorkspaceLayoutMenu.svelte`, `SnapshotPreviewModal.svelte`, `chartSnapshotService.ts`, `+page.svelte`, #232):**
  - Memperbaiki pemetaan opsi tata letak 2 panel yang sebelumnya tertukar terhadap orientasi grid Vela (`2 Horisontal · Atas & Bawah` → `'2v'`, `2 Vertikal · Kiri & Kanan` → `'2h'`) serta memusatkan metadata dan label tata letak *Branded Snapshot Frame* melalui `workspaceLayoutMeta.ts` tanpa mematahkan *Workspace State v2* tersimpan.

## [0.58.0] - 2026-11-25

### 🚀 Ditambahkan (Added)
- **Upstream Attribution Ledger & Tata Kelola Atribusi (`ADR-0033`, `src/lib/constants/attributions.ts`, `GLOSSARY.md`):**
  - Menambahkan registri atribusi terpusat bertipe ketat (`UPSTREAM_ATTRIBUTION_LEDGER`) yang memetakan 21 entri lintas 4 kategori (`engines`, `assets`, `typography`, `data_sources`) untuk seluruh engine (`@luxalgo/vela`, `pinets` & `@luxalgo/vela-pinets`, `acorn`/`astring`, Tauri v2, Rust Core & ekosistem crate, SQLite/`rusqlite`, Svelte 5 & Vite, CodeMirror 6), kurator aset visual (`Lucide Icons`, `Web3Icons`, `SpotHQ Cryptocurrency Icons`, `HatScripts Circle Flags`, `MrChartist Global Stock Logos`, `Ticker Logos`, `NVSTly Icons`, `ShaadyEmad Ticker Logos`, favicon domain resmi emiten IDX `IDX_COMPANY_DOMAINS`, serta vektor/37 preset tema orisinal `trawangan`), tipografi terbuka (`Plus Jakarta Sans` & `JetBrains Mono` OFL-1.1) & `Web Audio API Synthesizer`, serta sumber data publik (`Binance`, `Indodax`, `Bitunix`, `Hyperliquid`, `Coinbase Exchange`, `CoinGecko`, `DefiLlama`, `Yahoo Finance`, `Fair Economy / ForexFactory`) beserta `TRADEMARK_DISCLAIMER`.
- **Panel Atribusi Interaktif di Menu Tentang Aplikasi (`AboutTab.svelte`):**
  - Merender seluruh kartu `UPSTREAM_ATTRIBUTION_LEDGER` dengan gaya *Neo-Quant Tonal Shell* (`ADR-0029`), lencana lisensi, tautan proyek upstream interaktif, dukungan 3 bahasa (`jv`, `id`, `en`), dan kotak Sanggahan Merek Dagang (*Nominative Fair Use*).
- **Seksi Atribusi Landing Page & Tabel Kredit README 3 Bahasa (`docs/index.html`, `docs/style.css`, `docs/app.js`, `README.md`, `README.id.md`, `README.en.md`):**
  - Menambahkan navigasi dan seksi `#atribusi` terlokalisasi 3 bahasa (`JV | ID | EN`) di landing page serta tabel kredit lengkap dan tautan `ADR-0033` di ketiga berkas README resmi.

### 🔄 Diubah (Changed)
- **Kepatuhan Penuh Berkas `NOTICE` Upstream (`NOTICE`, `ADR-0033`):**
  - Memperluas berkas `NOTICE` di root repositori menjadi 3 bagian resmi yang mencakup *Mandatory Attribution Notice* `trawangan`, salinan lengkap `NOTICE` wajib dari **LuxAlgo Vela (`@luxalgo/vela`, Apache-2.0 Section 4d)**, serta pengungkapan lisensi **PineTS (`AGPL-3.0-only`)** dan seluruh pustaka, aset visual, font `OFL-1.1`, dan sumber data publik.

## [0.57.0] - 2026-11-24

### 🚀 Ditambahkan (Added)
- **Arekan Localization Engine (`jv` Default, `id`, `en`) (`ADR-0032`, `src/lib/i18n/`):**
  - Menambahkan dukungan tiga bahasa penuh dengan **Basa Jawa Ngoko Arekan (`jv`)** sebagai bahasa bawaan di seluruh antarmuka aplikasi (`Header`, `SettingsModal`, `AboutTab`, `RightDockRail`, `TradePlanTab`, `StatusBar`, dan seluruh modal), halaman *landing page* (`docs/index.html`), serta tiga berkas README berautan silang (`README.md`, `README.id.md`, `README.en.md`).
- **Docked Thesis Preview & Startup Spotlight Tour (`ADR-0032`, `TradePlanPreviewView.svelte`, `StartupTutorialModal.svelte`):**
  - Memindahkan kartu tesis dari atas kanvas grafik ke sub-tab **`Preview`** di dalam panel kanan `TradePlanTab` (`Preview` | `Form` | `Teks` | `Riwayat`) dan menghapus komponen `FloatingThesisCard.svelte`.
  - Menambahkan tur interaktif 6 langkah saat aplikasi pertama kali dijalankan (`StartupTutorialModal.svelte`) yang dapat diputar ulang kapan saja dari Header atau Pengaturan.
- **Opt-In Execution Bridge & Local MT5 Loopback (`ADR-0031`, `broker_bridge.rs`, `BrokerExecutionTab.svelte`, `OrderExecutionTab.svelte`):**
  - Menambahkan jembatan eksekusi manual **100% opsional (Default OFF)** untuk **Binance** (Spot/Futures), **Bitunix**, dan **Broker CFD MetaTrader 5** melalui generator EA resmi `TrawanganMT5Bridge.mq5` (`127.0.0.1:15555`).
  - Dilengkapi gerbang keamanan 3 tahap, tutorial pemasangan lengkap per broker, enkripsi lokal berbasis nonce 16-byte per-write (`v2:`), serta tiket order manual (`Tab Order`) yang terpisah tegas dari `TradePlanTab`.
- **Peta Jalan Mobile Readiness (`ADR-0030`):**
  - Mendokumentasikan arsitektur *single codebase* Tauri v2 untuk iOS dan Android, isolasi `#[cfg(desktop)]`, dan *Adaptive Touch Shell*.

### 🔄 Diubah (Changed)
- **Migrasi Lisensi ke Apache License 2.0 + `NOTICE` (`ADR-0032`):**
  - Mengganti lisensi dari MIT ke **Apache-2.0** dilengkapi berkas `NOTICE` wajib atribusi pembuat asli di repositori, dokumentasi, dan dialog `Tentang Aplikasi / About`.
- **Pembaruan Screenshot & Landing Page (`docs/`, `static/screenshots/`):**
  - Menyinkronkan 8 tangkapan layar terbaru ke `docs/assets/screenshots/` serta menyederhanakan *landing page* dan README tanpa nomor versi statis.

## [0.56.0] - 2026-11-23

### 🚀 Ditambahkan (Added)
- **Neo-Quant Tonal Shell & Primitif Kontrol Modern (`ADR-0029`, `themeEngine.ts`, `colorUtils.ts`, `ToggleSwitch.svelte`):**
  - Menetapkan arsitektur visual **Neo-Quant Tonal Shell** pada `DESIGN.md`, `GLOSSARY.md`, dan `ADR-0029` dengan pemisahan blok permukaan tonal `2px` di atas lapisan dasar `--bg-shell` (*full-bleed* `0px` pada perimeter shell).
  - Menambahkan helper `deriveShellColor()` dan injeksi otomatis `--bg-shell` di `themeEngine.ts` untuk seluruh 37 preset tema bawaan (gelap & terang) serta palet kustom 9D.
  - Membuat komponen primitif `ToggleSwitch.svelte` (`role="switch"`, dukungan keyboard & `prefers-reduced-motion`) untuk menggantikan tombol kotak teks `Aktif`/`Nonaktif`.

### 🔄 Diubah (Changed)
- **Skala Radius & Primitif Settings (`theme.css`, `SettingsModal.svelte`, tab `settings/`):**
  - Memperbarui skala radius desktop (`4px` / `5px` / `6px` / `8px` / `10px`), menaikkan `--text-dim` ke `#808080` (WCAG AA), dan menghilangkan *box-in-box fatigue* dengan mengubah baris Settings (`GeneralTab`, `ChartTab`, `ProfileTab`, `TypographyTab`, `AppearanceTab`) menjadi blok tonal tanpa border `1px` serta bilah aksen kiri `2.5px` pada item aktif.
- **Chrome Utama, Modal & Right Dock (`+page.svelte`, `Header.svelte`, `TopTabBar.svelte`, `DrawingToolbar.svelte`, `RightDockRail.svelte`, `StatusBar.svelte`, `WatchlistTab.svelte`, `AlertsTab.svelte`, `LayersTab.svelte`, `EventsTab.svelte`):**
  - Mengganti garis pemisah border `1px` antar-panel utama dengan celah tonal `2px`, menyelaraskan radius modal `10px` (`IndicatorModal`, `SymbolSearchModal`, `CreateAlertModal`, `ShortcutCheatsheetModal`, `DrawByHoldingModal`), serta membersihkan fallback legacy `#00f090`/`#00f0ff` dan animasi berulang pada ikon update.

## [0.55.0] - 2026-11-23

### 🚀 Ditambahkan (Added)
- **Shortcut Navigasi & Quick Chart Tabs (`CommandDispatcher`, `ChartTabsService`, `ChartSessionController`):**
  - Menambahkan pintasan manajemen *Chart Tabs* (`Ctrl+T` tab baru + modal simbol, `Ctrl+W` tutup tab aktif, `Ctrl+Tab`/`Ctrl+PageDown` & `Ctrl+Shift+Tab`/`Ctrl+PageUp` siklik, serta `Alt+1`–`Alt+9` dengan `Alt+9` ke tab terakhir).
  - Menambahkan pintasan navigasi *Right Dock* (`Alt+Shift+A` Price Alerts, `Alt+D` Data Window, `Alt+C` Events, `Alt+\` Right Dock Hider), siklus *favorite timeframes* (`[` / `]`), gulir ke lilin terbaru (`Alt+Shift+→`), pindah sel Multi-Chart (`Alt+[` / `Alt+]`), serta toggle visibilitas garis alert (`Alt+Shift+H`).
- **Mode Hollow Candles (`hollowCandles`, `ChartSessionController`, `PriceStylePicker`):**
  - Menambahkan opsi **Hollow Candles** (body bullish transparan penuh dengan garis tepi & sumbu mengikuti warna tema, sambil menjaga `bars` dan garis/label harga berjalan tetap solid) yang tersinkron di `Settings -> Grafik`, `Settings -> Tampilan`, dan pemilih gaya harga pada *Header*.
- **Kontrol Opasitas Global Objek Pane Utama (`mainPaneObjectsOpacity`, `mainPaneOpacityAdapter.ts`):**
  - Menambahkan slider **Opasitas Objek Pane Utama (`10%`–`100%`)** di `Settings -> Grafik` untuk meredupkan indikator overlay, *Native Volume Overlay* (saat menempel di pane `price`), VPVR, Pine drawings, dan gambar pengguna/Trade Plan pada pane utama tanpa memengaruhi lilin candlestick atau sub-pane indikator terpisah.
- **Toggle Visibilitas & Pewarnaan Tema Garis Price Alert (`showAlertLines`, `alertLineStyleHelper.ts`):**
  - Menambahkan toggle tampil/sembunyi garis Price Alert di `AlertsTab`, `Settings -> Grafik`, dan `Alt+Shift+H` sementara evaluasi & notifikasi latar belakang tetap berjalan aktif.

### 🔄 Diubah (Changed)
- **Desain Garis & Badge Price Alert (`Chart.svelte`, `chart.css`):**
  - Mengganti warna amber statis dengan token tema dinamis (`--bull-color`, `--bear-color`, `--brand-primary`) berdasarkan kondisi/peran alert (`resolveAlertLineTone`), memperramping garis putus-putus (`1px`) tanpa glow default, memperkecil badge (`16px`), serta menyembunyikan tombol sunting/hapus hingga *hover* atau fokus.

## [0.54.0] - 2026-11-19

### 🚀 Ditambahkan (Added)
- **Local Loopback TradingView Bridge & Dynamic Multi-Exchange Fallback (`bridge.rs`, `tradingViewBridgeService.ts`, `trawangan-tradingview-bridge.user.js`):**
  - Menambahkan HTTP loopback listener ringan di `127.0.0.1:47831` (`GET /ping`, `GET /open`) di backend Rust Tauri lengkap dengan header CORS dan fokus otomatis jendela aplikasi, serta userscript `@run-at document-start` (`@grant GM_xmlhttpRequest`, `@grant window.close`) untuk Firefox/Chrome yang melempar link TradingView (`?symbol=BITUNIX%3AMMTUSDT.P`) langsung ke `trawangan` tanpa dialog konfirmasi browser.
  - Menambahkan dynamic symbol probe ke bursa asal (tanpa dibatasi daftar 40 koin statis) beserta rantai fallback otomatis (`binance` → `bitunix` → `hyperliquid` → spot) dan kartu status + tombol salin/simpan userscript di `Settings -> System`.
- **Header 2 Baris OpenMarket, Quick Chart Tabs, & Derivatives Telemetry Strip (`TopTabBar.svelte`, `DerivativesTelemetryStrip.svelte`, `chartTabsService.ts`, `derivativesTelemetryService.ts`):**
  - Menambahkan **Quick Chart Tabs** persisten di baris teratas (`[Logo] [Simbol] [Timeframe] [×]`, drag-to-reorder, *middle-click* tutup tab, tombol `+`) serta kotak pencarian visual `Ctrl+K`.
  - Menambahkan **Derivatives Telemetry Strip** untuk kontrak Perpetual (`.P`) di Binance Futures, Bitunix Futures, dan Hyperliquid yang menampilkan harga live + `% 24h`, `24H VOLUME`, `OPEN INTEREST` (USD), dan `FUNDING / COUNTDOWN`.
- **Market Sessions Pill Interaktif di StatusBar (`MarketSessionsPill.svelte`, `worldClockService.ts`):**
  - Mengganti deretan pill jam lama dengan 1 pill ringkas berisi progress bar dan countdown sesi terdekat (`LDN opens 5m` / `LDN closes 4h 12m`) untuk 3 sesi utama global (**New York**, **London**, **Tokyo**; Jakarta IDX & Sydney ASX opsional di Settings).
  - Mendukung *hover* untuk melihat **timeline bar 24 jam** dan *click* untuk membuka popover `MARKET SESSIONS` (jam Local/UTC, countdown, sinkronisasi timezone chart, serta opsi `Hide from footer`).
- **Live Economic Events Countdown Pill & Tab Events (`macroEventsService.ts`, `NextEventPill.svelte`, `EventsTab.svelte`):**
  - Menambahkan pengambil kalender ekonomi mingguan live via Rust `universalFetch` + cache SQLite TTL 30 menit + fallback katalog statis yang otomatis sinkron dengan *Timeline Marks* di chart.
  - Menambahkan `NextEventPill` + ikon kalender di `StatusBar` dengan *hover* banner detail dan tab `Events` baru di `RightDockRail` (`IMP | TIME | EVENT | EXP | ACT`, filter `US & Crypto` / `All markets` / `Major only`, serta sinkronisasi penuh ke zona waktu pilihan pengguna seperti WIB/UTC).

### 🔄 Diubah (Changed)
- **Restrukturisasi Header & Penanda Event Chart (`Header.svelte`, `StatusBar.svelte`, `timelineMarksController.ts`, `ChartTab.svelte`):**
  - Mengubah penanda peristiwa makroekonomi pada sumbu waktu chart menjadi **titik putih minimalis** tanpa label huruf negara serta menambahkan toggle persisten **"Hanya High Impact di Chart"** di `EventsTab` dan `Settings -> Chart`.
  - Menyertakan kandidat dinamis `Bitunix Futures` pada fallback pencarian `SymbolSearchEngine`.

## [0.53.0] - 2026-11-18

### 🚀 Ditambahkan (Added)
- **Rework Total Bar Replay HUD (`ReplayBar.svelte`, `ReplaySession`):**
  - Mengganti bilah atas statis menjadi **Floating Draggable Pill HUD** di tengah-bawah kanvas (*zero layout shift* pada grafik WebGL) lengkap dengan *drag handle*, *viewport clamping*, dan *double-click* reset posisi.
  - Menambahkan **Interactive Timeline Scrubber** dengan preview tooltip waktu, penghitung progres (`currentStepIndex/totalReplayBars`), tombol **Ke Real-Time (`skipToEnd`)** tanpa menutup sesi Replay, serta **Speed Popover** (`0.5x`, `1x`, `2x`, `5x`, `10x`, `20x`).
  - Menambahkan **Garis Potong Magnetik (*Snap-to-Candle*)** beserta **Dimmed Future Curtain** (bayangan semi-transparan di sisi kanan garis potong) dan badge tanggal/harga saat memilih candle di grafik.
- **Custom Date & Time Popover (`ReplayDatePickerModal.svelte`):**
  - Mengganti modal layar penuh dan `<input type="datetime-local">` bawaan OS dengan popover kalender bulanan *dark-mode* kustom yang menempel di atas Replay HUD, dilengkapi chip *Quick Jump* (`24 Jam`, `3 Hari`, `7 Hari`, `30 Hari`, `Awal Chart`), stepper jam/menit, dan input ketik cepat `YYYY-MM-DD HH:mm`.
- **Utilitas Deduplikasi & Kloning Aman (`dedupeByKey.ts`, `safeClone.ts`):**
  - Menambahkan `dedupeByKey` untuk menjaga keunikan key render di daftar layers, watchlist, badge skala harga, dan overlay chart, serta `safeClone` untuk meng-unwrap objek `Proxy` Svelte 5 secara aman.

### 🔄 Diubah (Changed)
- **Pre-Fetch Konteks Historis & Multi-Timeframe Replay (`Chart.svelte`, `ReplaySession`):**
  - Menambahkan `ensureHistoricalContext` untuk memuat otomatis buffer konteks hingga 350 bar sebelum tanggal target (hingga 25.000 bar) serta `focusCameraOnTimestamp` untuk memfokuskan kamera dan skala harga ke titik potong.
  - Mempertahankan posisi waktu Replay saat berganti *timeframe* pada simbol yang sama (*multi-timeframe carry-over*) dan menutup sesi Replay otomatis saat berganti simbol.

### 🐛 Diperbaiki (Fixed)
- **Proyeksi Trade Plan pada Mode Replay & Error `structuredClone` (`chartDrawingController.ts`, `tradingPlanLifecycle.ts`):**
  - Memperbaiki `resolveCandleMetrics` agar membaca `activeChart.rawBars` dan memprioritaskan `cursorTime` Replay aktif, sehingga proyeksi maupun *re-plot* Trade Plan dari riwayat Vault muncul tepat di waktu Replay (bukan `Date.now()`).
  - Mengganti pemanggilan `structuredClone` mentah pada `TradingPlanLifecycle` dan `ChartDrawingController` dengan `safeClone` untuk menghilangkan `DataCloneError` saat menyunting/commit Trade Plan ber-Proxy Svelte 5.
- **Koneksi Driver Vela, Backfill Provider, & Pintasan Keyboard (`Chart.svelte`, `indodaxProvider.ts`, `bitunixProvider.ts`, `commandDispatcher.ts`):**
  - Menghidupkan kembali `stepBack`, `enableCutoffVisual`, `cancelCutoffVisual`, dan listener event `replay:*` pada `ReplayDriver`, serta memperbaiki pembacaan `ws.replay.state`.
  - Memperbaiki kalkulasi `fromSec` pada `IndodaxProvider.fetchBarsStrict` saat *backfill* mundur (`toSec - countBack * secondsPerBar`) dan penerusan `startTime`/`endTime` pada fallback Binance di `BitunixProvider`.
  - Memperbaiki bentrokan tombol `Space` antara `nav-watchlist-space` dan `replay-play-pause`, melengkapi matcher `←`/`→` serta `Shift+←`/`Shift+→` (`±10` bar), dan menangkap `Escape` di *capture phase* pada popover tanggal & menu speed agar tidak ikut membatalkan sesi Replay.

## [0.52.0] - 2026-11-16

### 🚀 Ditambahkan (Added)
- **Sistem Ikon Multi-Aset Lokal & Cache Resolusi Logo (`symbolLogoService`, `symbolLogoCache`, `SymbolLogo.svelte`):**
  - Menambahkan kurasi aset ikon lokal ke `static/icons/` yang mencakup kripto (`coins/`), saham AS & IDX (`stocks/`), bendera mata uang/forex (`flags/`), komoditas (`commodities/`), dan indeks makro/dominasi (`indices/`), lengkap dengan skrip sinkronisasi `scripts/sync-asset-icons.mjs` serta manifest otomatis `symbolLogoManifest.ts`.
  - Menambahkan `symbolLogoCache.ts` berbasis `localStorage` dengan TTL positif (30 hari) dan negatif (24 jam) untuk mempercepat pemuatan ulang logo serta mencegah permintaan 404 berulang.
- **Dukungan Distribusi Flatpak / Flathub:**
  - Menambahkan manifes Flathub, berkas `.desktop`, metadata AppStream (`metainfo`), dan tangkapan layar aplikasi untuk persiapan distribusi paket Linux melalui Flathub.

### 🔄 Diubah (Changed)
- **Pembaruan Komponen Tampilan Logo (`SymbolLogo.svelte`):**
  - Memperbarui resolusi logo multi-aset pada `Header.svelte`, `SymbolSearchModal.svelte`, dan `WatchlistTab.svelte` agar memanfaatkan manifest lokal dan cache resolusi logo secara terpadu.

## [0.51.1] - 2026-11-15

### 🐛 Diperbaiki (Fixed)
- **Ketahanan Pengecekan Pembaruan terhadap Rate Limit GitHub API (`UpdateService`):**
  - Menambahkan caching bersyarat berbasis `ETag` (`If-None-Match` / `304 Not Modified`) agar pengecekan ulang rilis tidak terus memotong kuota API.
  - Menambahkan *fallback* otomatis ke endpoint rilis statis (`latest.json` dan `SHA256SUMS.txt`) ketika GitHub REST API mengembalikan `HTTP 403` atau `429`, serta menyembunyikan label ukuran `0 B` pada daftar aset di `AboutTab.svelte` bila ukuran belum tersedia.
  - Menampilkan pesan error batas kuota beserta waktu reset (`x-ratelimit-reset`) apabila seluruh sumber gagal dijangkau.
- **Konsistensi Warna Candle Tema Setelah Restart & Pemulihan Multi-Chart:**
  - Memastikan `ChartSessionController.attach()` menerapkan warna `candles` dan `bars` tema aktif ke renderer WebGL2 sebelum `applyUserChartDefaultConfig`, sehingga warna candle tidak lagi kembali ke default pabrik saat aplikasi baru dimuat/di-restart.
  - Menyertakan konfigurasi warna candle tema aktif sebagai lapisan dasar pada `applyCellsSnapshot()` sebelum override `userChartDefaultConfig` dan `rendererConfig` masing-masing sel saat memulihkan workspace multi-chart.

## [0.51.0] - 2026-11-15

### 🚀 Ditambahkan (Added)
- **Notifikasi Multi-Kanal (Desktop Sistem, Bot Telegram, Discord Webhook):**
  - Menambahkan integrasi pengiriman notifikasi ke **Bot Telegram** (format HTML terstruktur dengan *HTML escaping* dan *footer* `trawangan`) dan **Discord Webhook** (*Rich Embed* dengan warna dinamis Bullish/Bearish/Cyan dan *footer* `trawangan`) untuk seluruh **Price Alerts** (termasuk *Plan-Linked Auto-Alerts*) serta **Pine Script Alerts** (`alert()` / `alertcondition()`).
  - Menambahkan kontrol toggle global independen per kanal di **Pengaturan → Umum & Audio** (`GeneralTab.svelte`), lengkap dengan input *Bot Token*, *Chat ID*, *Webhook URL* (disamarkan dengan opsi lihat/sembunyikan dan validasi format), serta tombol **Tes** interaktif per kanal.
  - Menambahkan command Tauri native `http_post` berbasis `reqwest` di backend Rust (`market.rs`, `commands.rs`) yang terhubung ke `universalFetch` (`httpClient.ts`) agar pengiriman HTTP `POST` di aplikasi desktop bebas dari blokir CORS.

### 🔄 Diubah (Changed)
- Menyelaraskan pelabelan dan teks notifikasi uji coba desktop menjadi **"Notifikasi Desktop Sistem"** lintas OS (Linux, Windows, macOS) serta mengekstrak helper `extractNotificationChannelsConfig` dan `sendDesktopAlertNotification` di `systemNotificationService.ts`.

## [0.50.0] - 2026-11-15

### 🚀 Ditambahkan (Added)
- **Ekspansi Katalog Indikator Bawaan:**
  - Menambahkan preset indikator **Double EMA**, **Key Levels**, dan **SMC** (*Smart Money Concepts*) ke katalog indikator bawaan.
- **Modul Arsitektur Deepening (`#207`–`#211`):**
  - Menambahkan `ChartStudyManager` (`chartStudyManager.ts`) sebagai pengelola siklus hidup studi Pine & Native (`VPVR`, **Native Volume Overlay**) berbasis sel.
  - Menambahkan `PineRuntimeCoordinator` (`pineRuntimeCoordinator.ts`) yang menyatukan telemetri strategi, bridge alert/warning Pine, dan resolusi lintas-simbol `fetchSeries` (`request.security()`) di balik satu registrasi per sel.
  - Menambahkan `rendererConfigSanitizer.ts` untuk validasi dan sanitasi konfigurasi renderer sebelum pemulihan dan persistensi **Workspace State v2**.

### 🔄 Diubah (Changed)
- **Konsolidasi Workspace State v2 (`#207`):**
  - Menghapus `WorkspaceFingerprintInput` dan menghitung fingerprint **Workspace Auto-Save Guard** langsung dari `SavedWorkspace` kanonikal yang telah dinormalisasi.
  - Menyatukan urutan pemulihan 5 langkah **ADR-0023** antara single-chart dan multi-cell melalui `restoreCellThroughPipeline`, serta menyempitkan `WorkspaceChartPort` menjadi kontrak deklaratif `captureWorkspaceSnapshot` / `applyWorkspaceSnapshot`.
- **Penyederhanaan Seam Kanvas & Shell (`#209`):**
  - Mengganti 19 blok `$effect` di `Chart.svelte` dengan metode rekonsiliasi prop idempoten `ChartSessionController.applyReactiveProps`.
  - Merutekan `+page.svelte` ke `ChartSessionController` bertipe penuh dan `ChartViewHandle` sempit, serta memangkas ~78 wrapper *pass-through* di `Chart.svelte` (**ADR-0003** §2.B).
- **Eksekusi Backtest Strategi Pine via Web Worker (`#210`):**
  - Memindahkan `runPineStrategyBacktest` dari *main UI thread* ke pipeline `ScriptingEngine` berbasis Web Worker (**ADR-0003** §2.C) dengan ekstraktor **Strategy Backtest Report** tunggal.
- **Kepemilikan Tunggal Sesi Pasar & Pemangkasan Kode Mati (`#208`, `#211`):**
  - Menjadikan `ChartSessionController` otoritas tunggal state sesi pasar (`regular` / `extended`) dan framing **Visible Range Presets** beserta deteksi *viewport drift*.
  - Menghapus kode mati produksi `calculateVpvrProfile`, `expandSessionZones`, `createSessionRendererConfig`, dan singleton stateful `marketSessionService`.

### 🐛 Diperbaiki (Fixed)
- Memperbaiki celah **Workspace Auto-Save Guard** sehingga perubahan `priceScaleCountdown` di level root maupun **Cell Snapshot** multi-chart langsung terdeteksi sebagai perubahan *dirty*.
- Memperbaiki `cloneIndicatorsToCells` agar mengkloning studi Pine maupun Native (`VPVR`) secara utuh lintas sel tanpa menimpa seluruh studi menjadi `language: 'pine'`.
- Memperbaiki presedensi state sesi pasar di `ChartTab.svelte` agar memprioritaskan state aktif dari `ChartSessionController` selaras dengan `StatusBar.svelte`.

## [0.49.0] - 2026-11-14

### 🚀 Ditambahkan (Added)
- **Hybrid In-App Auto-Updater & Deteksi Paket Linux (`ADR-0028`, `updater.rs`, `updateService.ts`, `updateHelpers.ts`):**
  - Mengintegrasikan `tauri-plugin-updater` dan `tauri-plugin-process` dengan verifikasi tanda tangan kriptografis `minisign` (`latest.json` + `.sig`) untuk pembaruan langsung di dalam aplikasi pada Windows, macOS, dan Linux `.AppImage`.
  - Menambahkan jalur updater native Rust (`download_and_verify_linux_package`, `install_linux_package_and_relaunch`, `open_local_installer_fallback`) khusus untuk paket sistem Linux `.rpm` (Fedora/RHEL/openSUSE) dan `.deb` (Debian/Ubuntu) lengkap dengan verifikasi `SHA256SUMS.txt`, elevasi standar `pkexec` (`dnf`/`zypper`/`rpm`/`apt-get`) beserta fallback `xdg-open`, serta *relaunch helper* yang melepas lock `tauri-plugin-single-instance` secara bersih.
  - Menambahkan `detect_install_environment` untuk mendeteksi asal instalasi runtime (`FLATPAK_ID`, `APPIMAGE`, `rpm -qf`, `dpkg -S`, arsitektur CPU, dan mode dev) sehingga pengguna Fedora `.rpm` langsung diarahkan ke paket `.rpm` (~6,7 MB) alih-alih `.AppImage` (~83 MB).
- **UX Pembaruan Non-Blocking & Persistensi Versi Diabaikan (`AboutTab.svelte`, `Header.svelte`, `StatusBar.svelte`, `+page.svelte`):**
  - Menambahkan progress unduhan persentase & ukuran MB *real-time* non-blocking di pill `Header`/`StatusBar` serta `AboutTab`, langkah konfirmasi **Pasang & Restart Sekarang**, drawer unduhan manual lintas format, banner panduan mode *store-managed* (Flatpak), pengecekan berkala tiap 6 jam, dan tombol **Abaikan Versi Ini** yang tersimpan di SQLite (`dismissed_update_version`).
- **Pipeline Manifest Rilis Terpusat (`release.yml`, `generate-release-manifests.mjs`):**
  - Menambahkan job `publish` pasca-matrix untuk menyusun `latest.json` dan `SHA256SUMS.txt` secara bebas *race condition* tanpa mengubah nama aset biner existing.

## [0.48.0] - 2026-11-14

### 🚀 Ditambahkan (Added)
- **Pemilih Gaya Harga pada Header (`#193`, `PriceStylePicker.svelte`, `Header.svelte`, `ChartSessionController`):**
  - Menambahkan dropdown pemilih gaya visual harga di bilah header untuk beralih instan antara **Candles**, **Heikin-Ashi**, **Bars**, **Line**, **Area**, dan **Baseline**, lengkap dengan persistensi workspace SQLite serta sinkronisasi *multi-chart*.
- **Katalog Terpadu & 76 Indikator Bawaan Vela (`#194`, `indicatorCatalogService.ts`, `IndicatorModal.svelte`):**
  - Menghadirkan 76 indikator native berkinerja tinggi di modal indikator yang terorganisasi berdasarkan kategori (*Trend*, *Momentum*, *Volatility*, *Volume*, *Profile*) berdampingan dengan preset Pine Script.
- **Dialog Pengaturan & Persistensi Indikator Native (`#195`, `IndicatorSettingsModal.svelte`, `indicatorRegistry.ts`):**
  - Menambahkan dialog pengaturan dinamis dari skema input masing-masing indikator native (panjang periode, sumber harga, pengali, warna garis, dan gaya isian) dengan pembaruan *real-time* serta penyimpanan parameter ke SQLite.
- **Studi Visible Range Volume Profile / VPVR (`#196`, `vpvrProfile.ts`, `IndicatorModal.svelte`):**
  - Mengintegrasikan studi VPVR native pada kanvas WebGL2 untuk merender histogram volume per level harga dalam rentang *viewport* aktif lengkap dengan **VAH**, **VAL**, dan **POC** yang dihitung ulang dinamis saat *pan/zoom*.
- **Resolusi Lintas-Simbol Pine Script `request.security` (`#197`, `pineSeriesAdapter.ts`, `ChartSessionController`):**
  - Menyuntikkan adaptor `fetchSeries` ke `PineWorkerEngine` sehingga skrip Pine dapat mengambil seri simbol eksternal, indeks dominasi (`BTC.D`), atau *spread* lintas-pasar dengan prioritas baca cache SQLite sebelum fallback ke *market feed* aktif.
- **Subsistem Timeline Marks & Penanda Kalender Makro (`#198`, `timelineMarksController.ts`, `macroCalendarCatalog.ts`, `ChartTab.svelte`):**
  - Merender penanda acara interaktif di sepanjang sumbu waktu untuk event kalender makroekonomi, milestone eksekusi *trade plan*, dan catatan jurnal lengkap dengan pengelompokan otomatis (*clustering*) saat *zoom-out* serta opsi tampilan di **Pengaturan → Kanvas & Grafik**.
- **Penanda Eksekusi Strategi Pine & Telemetri Performa (`#199`, `pineStrategyTelemetry.ts`, `ChartSessionController`):**
  - Merender panah dan label eksekusi *buy/sell* (`TradeExecution`) langsung di atas lilin grafik saat menjalankan skrip `strategy(...)`, serta mengekspos metrik simulasi *backtesting* (`StrategyState`: *Net PnL*, *Win Rate*, *Max Drawdown*, *Profit Factor*).
- **Hitung Mundur Penutupan Lilin (`#201`, `ChartSessionController`, `ChartTab.svelte`):**
  - Menghubungkan *wall-clock* terpusat (`SecondClock`) ke seluruh *cell* grafik WebGL2 agar hitung mundur penutupan *candle* pada sumbu harga kanan tetap sinkron tanpa *drift* di tata letak *multi-chart*.
  - Menambahkan opsi **Hitung Mundur Penutupan Lilin** pada modal **Pengaturan → Kanvas & Grafik**.
- **Jembatan Alert & Warning Pine Script (`#202`, `pineAlertBridge.ts`, `PineEditor.svelte`, `AlertNotificationToast.svelte`):**
  - Menyalurkan panggilan `alert(...)` dari skrip Pine ke sistem alert terminal (*toast* & notifikasi desktop) serta menampilkan peringatan kompilasi/eksekusi di konsol `PineEditor`.
  - Menyediakan dukungan *mute/unmute* alert per-indikator.
- **Panel Inspektor DataWindow (`#203`, `dataWindowService.ts`, `DataWindow.svelte`, `RightDockRail.svelte`):**
  - Menambahkan tab **Data Window Inspector** pada **Right Dock Rail** untuk membaca waktu, harga OHLCV, dan nilai grup indikator di posisi *crosshair* (otomatis kembali ke *bar* terakhir saat kursor keluar dari kanvas).
- **Toolbar Preset Rentang Waktu Terlihat (`#204`, `rangePresetService.ts`, `RangePresetBar.svelte`):**
  - Menghadirkan bilah tombol cepat (`1D`, `5D`, `1M`, `3M`, `6M`, `YTD`, `1Y`, `ALL`) serta pintasan `Alt+R` untuk membingkai rentang waktu grafik dalam satu lintasan (*single-pass*).
- **Zona Sesi Pasar & Shading Jam Perdagangan RTH/ETH (`#205`, `marketSessionService.ts`, `yahooFinanceProvider.ts`, `StatusBar.svelte`):**
  - Mendukung peralihan sesi **RTH** (jam bursa reguler) dan **ETH** (*Pre-Market* & *Post-Market*) dengan *shading* zona sesi untuk ekuitas/indeks Yahoo Finance, sementara instrumen kripto 24/7 otomatis diisolasi.
- **Clipboard & Pengaturan Cepat Objek Gambar (`#206`, `chartDrawingController.ts`, `commandDispatcher.ts`):**
  - Menambahkan dukungan salin dan tempel objek gambar (`Ctrl+C` / `Ctrl+V`), duplikasi cepat (`Ctrl+D`), serta akses cepat pengaturan objek gambar melalui klik ganda (*double-click*) lengkap dengan perlindungan batas instrumen/bursa.

### 🔄 Diubah (Changed)
- **Konsistensi Antarmuka Pengaturan & Penghilangan Bilah Preset Ganda (`#192`, `#200`):**
  - Menonaktifkan bilah bawah bawaan Vela (`bottombar: false`) agar tidak bertumpuk dengan `RangePresetBar` milik terminal.
  - Menyeragamkan label pengaturan hitung mundur ke Bahasa Indonesia pada tab **Kanvas & Grafik**.
  - Menyelaraskan warna overlay volume native agar otomatis mengikuti palet tema aktif (`#192`).

### 🐛 Diperbaiki (Fixed)
- **Perbaikan Chart Hitam Saat Startup (`effect_update_depth_exceeded`):**
  - Membungkus pemanggilan metode `ChartSessionController` di dalam `$effect` `Chart.svelte` dengan `untrack(...)`, menekan event `onConfigChanged` saat sinkronisasi internal (`withSuppressedPersistEvents`), dan menambahkan *early return* pada `setSession` agar tidak memicu *infinite `$effect` loop* saat aplikasi dibuka.
- **Persistensi Penanda Timeline Lintas Simbol & Riwayat (`#198`):**
  - Memastikan *timeline marks* tetap bertahan saat perpindahan simbol, pembaruan *viewport*, dan pemuatan data historis tambahan.

## [0.47.0] - 2026-11-14

### 🚀 Ditambahkan (Added)
- **Navigasi Koin Cepat & Interaksi Kartu Alert Penuh (`AlertsTab.svelte`):**
  - Mengubah seluruh baris kartu alert menjadi target klik interaktif (`role="button"`, `tabindex="0"`) sehingga klik di area mana saja pada kartu langsung mengalihkan grafik chart utama ke simbol koin terkait (`onSelectSymbol`).
  - Menambahkan penanda visual koin aktif (`.is-active-coin`) berupa aksen border kiri warna cyan (`--brand-cyan`) dan latar transparan halus untuk koin yang sedang dibuka di chart.
  - Mengisolasi tombol aksi kartu (Pause/Play, Reset, Edit, Hapus) dengan `e.stopPropagation()` agar tidak memicu pergantian chart secara tidak sengaja.
- **Pemisahan Section Alert Aktif vs Riwayat Terpicu & Tombol Cepat Bersihkan (`AlertsTab.svelte`):**
  - Mengelompokkan tampilan alert menjadi dua bagian: **Aktif** (termasuk status dijeda) di bagian atas dan **Riwayat Terpicu** di bagian bawah yang dapat dilipat (*collapsible*).
  - Menambahkan tombol cepat **Bersihkan** pada header section riwayat dengan proteksi konfirmasi dua langkah (*two-step inline confirmation*).
- **Filter Simbol Koin Dinamis di Sub-Toolbar (`AlertsTab.svelte`):**
  - Menghasilkan pil filter koin secara dinamis untuk seluruh simbol instrumen yang memiliki alert terdaftar lengkap dengan *counter badge* dan dukungan *horizontal scroll*.
- **Menu Hapus Massal & Hapus per Simbol Terpusat (`AlertsTab.svelte`, `alertService.ts`):**
  - Menambahkan metode `deleteAlertsBySymbol(symbol: string): Promise<number>` dan `deleteTriggeredAlerts(symbol?: string): Promise<number>` pada `alertService`.
  - Menambahkan menu dropdown popover hapus massal di sub-toolbar dengan opsi: *Hapus Semua Alert*, *Bersihkan Alert Terpicu*, serta daftar *Hapus per Simbol* individual.
  - Menerapkan konfirmasi dua langkah inline (tombol berubah status konfirmasi merah selama 3.5 detik) dengan pembatalan otomatis jika diabaikan.

### 🐛 Diperbaiki (Fixed)
- **Perbaikan Dropdown Hapus Massal Terpotong & Event Bubbling Reset Konfirmasi (`AlertsTab.svelte`):**
  - Memperbaiki properti CSS `overflow: hidden;` pada `.alert-sub-toolbar` menjadi `overflow: visible;` dan `position: relative; z-index: 10;` sehingga popover menu hapus tidak terpotong dan tampil sempurna di atas daftar alert.
  - Memperbaiki event bubbling pada tombol menu dan tombol *Bersihkan* dengan `e.stopPropagation()` agar klik tombol tidak memicu `handleOutsideClick` di level `window` yang sebelumnya me-reset status konfirmasi sebelum aksi sempat dieksekusi.

## [0.46.0] - 2026-11-12

### 🚀 Ditambahkan (Added)
- **Skema SQLite Terstruktur v1 & Migrasi Atomik (`src-tauri/src/db/`, Spec #171, ADR-0025):**
  - Memodularisasi lapisan penyimpanan Rust menjadi modul domain (`db/schema.rs`, `db/migration.rs`, `db/workspaces.rs`, `db/drawings.rs`, `db/watchlists.rs`, `db/alerts.rs`, `db/plans.rs`, `db/preferences.rs`, `db/providers.rs`, `db/pine.rs`, `db/candles.rs`) dengan *schema versioning* SQLite (`v0 -> v1`), migrasi atomik dari `layout_slots`, serta perintah `clone_workspace_drawings` dan hapus workspace anti-yatim langsung di SQLite.
  - Menambahkan query batch `load_all_app_preferences`, kontrak `Bootstrap Hydration` di `PersistenceService.bootstrap()`, serta mekanisme gating mounting aplikasi startup di `+page.svelte`.
- **Migrasi Satu-Kali `localStorage` & Perlindungan Bucket C (Spec #172, ADR-0026):**
  - Menambahkan `legacyMigration.ts` berbasis allowlist eksplisit untuk memigrasikan pengaturan/preferensi lama ke tabel `app_preferences` SQLite dan menghapus kunci lama pasca-konfirmasi, sambil menjaga proteksi mutlak bagi **Bucket C** (**Exit Flush & Pending Override** ADR-0023 dan **Crypto Macro Index** ADR-0024).
- **Kontrak `DrawingScope` & Otoritas Tunggal Plan Aktif (`ADR-0027`, Spec #174):**
  - Menambahkan tipe kontrak `DrawingScope` beserta metode scoped (`loadScopedDrawings`, `saveScopedDrawingsDebounced`, `flushScopedDrawings`, `clearScopedDrawings`) dan resolusi fallback 6-tahap terpusat di `PersistenceService`.
  - Menjadikan envelope `_trawangan_meta` dan `TradingPlanLifecycle` sebagai otoritas tunggal plan aktif di atas fallback warisan `SavedWorkspace.activePlans` (`hasAuthoritativePlanMeta`), serta mendokumentasikannya pada `docs/adr/0025`, `0026`, `0027`, amandemen `ADR-0003` / `ADR-0023`, dan `GLOSSARY.md`.

### 🔄 Diubah (Changed)
- **Konsolidasi Total Konfigurasi, Provider Feed, & Preferensi UI ke SQLite (Spec #172):**
  - Memindahkan persistensi `workspaces`, `watchlists` relasional, `price_alerts`, **Trade Plan Vault**, `appSettings`, `chartDefaultConfig`, `lastActiveWorkspaceId`, daftar provider pasar (`loadProviders` / `saveProvider` / `setActiveProvider` / `deleteProvider`), serta 10 kunci preferensi UI tertutup (`UiPreferenceKey`, **Bucket B**) ke `PersistenceAdapter` / `PersistenceService` dengan penghapusan penulisan dual-write dan slot legacy `layout_slots`.
- **Pencabutan `resolveDrawingKey` & Isolasi Envelope Per-Instrumen (`ChartDrawingController`, `TradingPlanLifecycle`, Spec #174):**
  - Mencabut impor dan kalkulasi `resolveDrawingKey` / `resolveDrawingStorageKey` dari `ChartDrawingController` ke `PersistenceService`.
  - Memperbarui `toPersistedEnvelope(symbolFilter?)`, `hydrateFromEnvelope(meta, symbolFilter?)`, dan `reconcileCanvasMutation` melalui helper murni `filterEnvelopeEntries` agar `activePlans`, `planDrawingIds`, dan `drawingMetadata` terisolasi per instrumen di workspace multi-sel tanpa menulis ke **Trade Plan Vault** saat drag/hapus kanvas.

### 🐛 Diperbaiki (Fixed)
- **Arsitektur *Fail-Loud* `TauriSqliteAdapter`, *Falsy Reads*, & Penyaluran Error ke `Terminal Logs` (Spec #173):**
  - Mencabut `fallbackAdapter`, `InMemoryLocalStorageAdapter` fallback, penelanan `try/catch`, serta permukaan `listDrawingKeys` dari `TauriSqliteAdapter`, menjadikan error IPC SQLite langsung terpropagasi (`fail-loud`), dan menambahkan mode `memoryOnly` + `clearMemory()` pada adapter web.
  - Memperbaiki *falsy reads* string kosong (`""`) pada `TauriSqliteAdapter` dan `PersistenceService.loadWatchlist()`, menyalurkan kegagalan `flushDrawings` / `saveDrawingsDebounced` via hook `onError` ke **Terminal Logs**, serta menambah suite uji mocked `invokeFn` (`tests/tauriSqliteAdapter.test.ts`).
- **Perbaikan `clearAll()` & Kebangkitan Plan Terhapus (Spec #174):**
  - Memperbaiki `ChartDrawingController.clearAll()` agar membersihkan dokumen gambar melalui `clearScopedDrawings(resolveActiveDrawingScope())` serta mencegah `restoreWorkspaceChartAndPlans` membangkitkan kembali plan yang sudah dihapus ketika dokumen membawa `_trawangan_meta` (`activePlans: []`).

## [0.45.1] - 2026-11-12

### 🐛 Diperbaiki (Fixed)
- **Isolasi Identitas Instrumen Kustom & Perlindungan Feed Global (`instrumentIdentity.ts`, `macroIndexCatalog.ts`, `watchlistUtils.ts`, `FeedTab.svelte`):**
  - Menambahkan `MACRO_PROVIDER_ALIASES`, `isMacroProviderAlias`, dan `hasExplicitNonMacroProvider` serta menjaga prefiks eksplisit non-makro (`custom:*`, termasuk `rawPrefix.startsWith('custom')`) agar instrumen kustom dengan simbol serupa (seperti `custom:TOTAL`) tetap terisolasi dari katalog dan feeder `macro`.
  - Memisahkan `setActiveProviderContext` dan menjaga `setActiveProvider('macro')` di `chartSessionController.ts` agar tidak menimpa provider feed global secara keliru, menghapus opsi `'macro'` dari pengaturan global `FeedTab.svelte` sehingga feeder makro murni berjalan per sel, serta meneruskan `providerId` pada `onActiveCellChange`.
- **Akurasi Basket Makro, TTL Cache SQLite, & Penghapusan Volume Sintetis (`macroBasketCoordinator.ts`, `market/index.ts`, `market.ts`):**
  - Menambahkan pengambilan paralel riwayat supply harian `USDC` (**DefiLlama** `stablecoin/2` via `parseLlamaTokenSeries`) agar seri historis `TOTAL`, `TOTAL2`, dan `TOTAL3` selaras penuh.
  - Menambahkan pelacakan TTL pada metadata cache `trawangan_macro_cache_meta_v1` (`5m` intraday / `15m` daily+) lengkap dengan pembaruan latar *stale-while-revalidate* (`onBackgroundRefresh`) serta perbaikan logika bayangan agar cache SQLite/memori lama tidak dilewatkan tanpa cek TTL.
  - Menambahkan paginasi mundur OHLC **Coinbase Exchange** hingga `300` bar (`COINBASE_MAX_PAGES = 6`) dan menghapus batas `missing.length <= 8` pada `fetchLiveMacroTickers`.
  - Mengubah `Candle.volume?: number` menjadi opsional di TypeScript, melepas `volume` sintetis pada pembacaan SQLite (`stripSyntheticVolume`) serta `getLatestLiveBar`, dan menempatkan normalisasi `volume: c.volume ?? 0` khusus pada boundary Tauri IPC (`store_cached_candles`) serta `strategyEngine.ts`.
- **Kontras Sumbu Vela, Sentinel `'MACRO_USD'`, & Keterhubungan `FeedHealth` (`macroVelaAxisAdapter.ts`, `priceScaleOverlayController.ts`, `market/index.ts`):**
  - Mengganti kalkulasi kontras duplikat termasuk warna teks keras pada crosshair `chip` ke `resolveContrastTextColor` (`colorUtils.ts`), serta memusatkan pemformatan tick zoom-adaptif ke `formatMacroCompactValue` (`macroIndexCatalog.ts`).
  - Menghilangkan sentinel `'MACRO_USD'` pada `priceScaleOverlayController.ts`, `priceScaleLabelService.ts`, dan `SymbolLogo.svelte`, serta menghubungkan `MacroFeedHealthObserver` (`feedHealth`) dan `isProviderBlocked(providerId)` di `MarketFeedService`.

### 🔄 Diubah (Changed)
- **Modularisasi Basket Math, Kategori Pencarian `INDEX`, & Sinkronisasi Dokumentasi:**
  - Mengekstrak kalkulasi matematis dan kalender resampling murni ke `src/lib/services/macroBasketMath.ts`, menyatukan helper `isTauriEnvironment()` di `src/lib/utils/tauriEnv.ts`, serta merapikan singleflight (`runCachedSingleflight`) dan concurrency pool (`runWithConcurrency`).
  - Mengklasifikasikan katalog `macroAdapter.ts` dengan `type: 'index'` (`SearchFilterType = 'all' | 'spot' | 'perp' | 'index'`), merapikan badge `INDEX` dan UI di `SymbolSearchModal.svelte`, `Header.svelte`, `StatusBar.svelte`, serta `CreateAlertModal.svelte` (`color-mix` berbasis `--brand-cyan`, `--radius-xs: 2px`, dan tooltip akurasi `.feed-badge.macro`).
  - Memperbarui `README.md`, galeri tangkapan layar, `DESIGN.md`, etalase `docs/` (`index.html`, `style.css`, `app.js`), menyempurnakan `docs/adr/0024-crypto-macro-index-and-synthetic-basket-feeder.md` (termasuk catatan *trade-off* `ADR-0003` §2.B Stack Division), serta memperluas uji regresi pada 5 suite test terkait.

## [0.45.0] - 2026-11-12

### 🚀 Ditambahkan (Added)
- **Dukungan Crypto Macro Index & Feeder Basket Sintetis Terkalibrasi (`macro` Provider, ADR-0024):**
  - Menambahkan 7 indeks agregat pasar kripto non-tradable ke kategori **Makro Kripto**: indeks kapitalisasi pasar USD (`TOTAL`, `TOTAL2`, `TOTAL3`, `OTHERS`) dan indeks dominasi persen (`BTC.D`, `ETH.D`, `USDT.D`) lengkap dengan resolusi alias pencarian (`TOTAL1`, `TOTALCAP`, `CRYPTOCAP`, `BTCD`, `ETHD`, `USDTD`) tanpa membutuhkan prefiks bursa manual.
  - Membangun pipeline komposit lokal bebas paywall (`macroIndexCatalog.ts`, `macroBasketCoordinator.ts`, `macroIndexProvider.ts`, `macroAdapter.ts`): menyusun Top-30 konstituen non-wrapped CoinGecko (mengecualikan token wrapped/liquid-staked seperti `WBTC`, `STETH`, `WSTETH` guna mencegah penghitungan ganda) plus kalibrasi `/global`, riwayat supply harian stablecoin dari **DefiLlama Stablecoins API**, serta OHLC multi-timeframe **Binance Spot** dengan failover otomatis ke **Coinbase Exchange** dan cadangan statis saat HTTP `429`.
  - Menambahkan perintah Tauri IPC `load_cached_candles` dan `store_cached_candles` (`src-tauri/src/commands.rs`, `src-tauri/src/lib.rs`) untuk cache read-through SQLite lokal terisolasi di bawah kunci `macro:<SYMBOL>` demi pemuatan ulang instan.
  - Menerapkan kebijakan ketat **Isolasi Beban Nol Latar (Strict Active-Chart Only)**: feeder `macro` hanya melakukan sinkronisasi komponen dan polling batch ringan ~10 detik selama grafik indeks terkait aktif terbuka; polling latar Watchlist, `Background Alert Engine`, `getWatchlistTickers`, `watchSymbolTicker`, serta preview `Ctrl+K` tidak memicu request feeder makro tanpa memengaruhi simbol reguler sedikit pun.
  - Memperbarui adapter visual dan presisi harga khusus indeks makro tanpa mengganggu pair biasa: pembungkus runtime non-invasif per sel `@luxalgo/vela` (`macroVelaAxisAdapter.ts`) untuk notasi ringkas `T`/`B`/`%`, tick zoom-adaptif anti-duplikat, chip crosshair, DataWindow, tag harga live, dan penyembunyian otomatis `Native Volume Overlay` (dengan pemulihan preferensi volume saat kembali ke pair reguler); monogram SVG/offline tanpa lookup CDN; lencana transparan `SYNTHETIC (~1Y)` di `Header`, `StatusBar`, dan `SymbolSearchModal`; serta dukungan parsing & pemformatan `T`/`B`/`%` di `priceScaleLabelService.ts`, `priceSnapService.ts`, `chartSnapshotService.ts`, dan `alertFormHelper.ts`.
  - Menambahkan 4 suite pengujian baru (`tests/macroIndexCatalogAndIdentity.test.ts`, `tests/macroBasketSynthesis.test.ts`, `tests/macroZeroBackgroundIsolation.test.ts`, `tests/macroPriceFormattingAndTicks.test.ts`) serta memperbarui `GLOSSARY.md` dan `docs/adr/0024-crypto-macro-index-and-synthetic-basket-feeder.md`.

### 🔄 Diubah (Changed)
- **Rework Landing Page Anti-Slop, `DESIGN.md`, & Pengerasan CI/CD Rilis:**
  - Merombak laman etalase web `docs/` (`index.html`, `style.css`, `app.js`, `sitemap.xml`, aset tangkapan layar) selaras dengan pedoman arsitektur desain `DESIGN.md` (*Signature Cyber-Monochrome*, tabel paritas Zero-Paywall, galeri tab WAI-ARIA, akordion FAQ, deteksi OS tombol unduh, dan aksesibilitas keyboard penuh).
  - Memperketat workflow `.github/workflows/release.yml` dengan fallback mirror `apt` Ubuntu (`mirrors.edge.kernel.org` / `mirror.rackspace.com`), batas timeout step setup Linux, serta dukungan filter `platform` pada pemicu `workflow_dispatch`.

## [0.44.0] - 2026-11-11

### 🚀 Ditambahkan (Added)
- **Tombol Quick Watchlist (Bintang 1-Klik) di `Header` & Seam `WatchlistUtils` (Spec #164, #166):**
  - Menambahkan tombol ikon **Bintang** tepat di antara pil pencarian simbol dan dropdown bursa aktif pada `Header` untuk memasukkan atau menghapus `(activeSymbol, activeProviderId)` ke/dari daftar pantau aktif dalam satu klik tanpa membuka paksa atau menutup Right Dock Panel.
  - Mengonsolidasikan helper sadar-bursa (`isSymbolInWatchlist`, `toggleSymbolInWatchlist`, dan `removeSymbolFromWatchlist`) di `watchlistUtils.ts` dengan dukungan normalisasi `yahoo`, format legacy tanpa prefiks, pengabaian token `#section:`, serta pencatatan otomatis ke `Terminal Logs` melalui `WatchlistRegistryService.updateActiveItems`.
  - Menggunakan token adaptif tema `var(--status-warn)` dan `color-mix()` sehingga ikon Bintang aktif tetap menjaga kontras di seluruh 37 preset tema gelap maupun terang.

### 🔄 Diubah (Changed)
- **Perampingan `Header`, `ActionsMenu`, & Pelestarian Penuh Pine Script v6 IDE (#165, Amends ADR-0004):**
  - Menghapus badge `terminal`, switcher ganda `Terminal | Pine IDE` beserta divider ekstra, tombol `Fullscreen` di ujung kanan, CSS duplikat pada grup simbol, serta sub-item `"Buat Price Alert"` dari `ActionsMenu`.
  - Mempertahankan 100% akses **Pine Script v6 IDE** melalui `Right Dock Rail` (`<>`), `Library Indikator` (`Edit di IDE`, `+ Buat Skrip Baru`, `Skrip Saya`), `Unified Object Tree` (`<>`), pintasan `Alt+E`, penyimpanan skrip lokal SQLite, serta pintasan `F11` & `Alt+A`. Panduan di `HelpTab` diperbarui menunjuk ke jalur akses aktif tersebut.
- **Penyederhanaan Panel Watchlist (#167, Amends ADR-0008):**
  - Menghapus baris `.sub-toolbar` duplikatif (`Cari simbol`, `Cari Pair`, `+`, tambah kategori), input tambah cepat inline, omni-search lokal panel, modal tambah kategori, *hook* yatim `lastActiveSectionId`, dan instance cadangan `SymbolSearchModal` di `WatchlistPanel`, sembari mempertahankan penuh `WatchlistSwitcher`, kontrol *section divider* kategori, drag-and-drop urutan, dan pencarian simbol global (`Header`, `Ctrl+K`, *Type-to-Search Canvas Guard*).
  - Memperbarui pesan *empty-state* daftar pantau untuk mengarahkan pengguna ke tombol Bintang `Header` atau `Ctrl+K`.
- **Rebalance Telemetri Live `StatusBar` (#168, Amends ADR-0004):**
  - Menghapus tiga badge statis dekoratif di sisi kiri (`Engine: NATIVE_SYS_X64`, `SQLite Local ACTIVE`, `Pine Script v6 Runtime Ready`) dan merelokasi metrik telemetri live (`FPS`, `Ping / Feed Connection Guard + DELAYED 15M`, serta `RAM`) ke kluster kiri di sebelah pill `Update`, sambil mempertahankan jam lokal, `World Clocks`, `Buy Me Coffee`, dan `Terminal Logs`.
- **Penghapusan End-to-End `Chart Deep Link Bridge`, Userscript, & `Smart Clipboard Watcher` (#169, Amends ADR-0007 Bagian 2–5):**
  - Menghapus userscript Tampermonkey (`scripts/trawangan-browser-bridge.user.js`), `ClipboardWatcherService`, `UrlInterceptorService`, `BrowserBridgeGuide`, pengaturan/tips clipboard di `GeneralTab`, tampilan toast tautan clipboard, listener `deep-link-received`, serta dependensi Rust `tauri-plugin-deep-link` dan pin `rust-ini` sambil mempertahankan fokus/unminimize `single_instance`, peluncur URL eksternal `urlService`, dan kompatibilitas aman deserialisasi konfigurasi lama di `resolveAppSettings`.
  - Mengubah label tab navigasi `system` di `SettingsModal` menjadi **`Sistem & Telemetri`**.
- **Pembersihan Komponen Header Yatim & `QuickSymbolsConfig` (#170, Amends ADR-0008):**
  - Menghapus komponen header yang tak terpakai (`WorkspaceMenu`, `LayoutGridSelector`, `QuickSymbolsDropdown`) serta antarmuka, default, dan metode persistensi mati `QuickSymbolsConfig` sembari menjaga keutuhan `WorkspaceLayoutMenu` dan status `watchlistSymbols` aktif.

## [0.43.0] - 2026-11-11

### 🚀 Ditambahkan (Added)
- **Skema Workspace State v2, Tata Letak Pane Adaptif & Persistensi Multi-Cell (ADR-0023):**
  - Memperkenalkan `WORKSPACE_SCHEMA_VERSION = 2` (`workspaceSchema.ts`) dengan migrasi otomatis *backward-compatible* dari dokumen v1 ke v2 saat pemuatan.
  - **Pane Layout Berbasis Signature & Guard Volume Native:** Menyimpan proporsi sub-pane indikator dan status *collapsed* menggunakan `PaneLayoutEntry` (`signature`, `weight`, `collapsed`) yang tahan terhadap pemuatan asinkron worker Pine Script, disertai `installEnsurePaneGuard` dan persistensi tinggi panel indikator Volume native (`getNativeIndicators` / `applyNativeIndicators`).
  - **Multi-Cell Hybrid Restore (Keputusan K1):** Menyimpan serta memulihkan `trackSizes`, `activeCellIndex`, dan konfigurasi per sel (`symbol`, `timeframe`, `priceStyle`, `rendererConfig`, `indicators` per sel ketika sinkronisasi indikator nonaktif, serta gambar terisolasi per sel via `restoreAllCellDrawings`).
  - **Kloning Drawing Lintas Workspace saat "Save As":** Menambahkan query SQLite `list_drawing_keys` di backend Rust (`db.rs`, `commands.rs`) dan `cloneWorkspaceDrawings()` agar seluruh objek gambar dan metadata trading plan ikut tersalin saat workspace baru disimpan dari sesi aktif.
  - **Kelengkapan Viewport, Default Chart, Kartu Tesis, & Toolbar (K2 & K3):** Memulihkan posisi scroll historis (`visibleRange` ketika `atLiveEdge === false`) setelah data historis selesai dimuat, menambahkan tombol **"Simpan sebagai Default"** pada tab Pengaturan Grafik (`ChartTab.svelte`) dengan hirarki prioritas `workspace/cell > user default > factory`, serta menyimpan geometri `FloatingThesisCard` dan status `snapMode`/`stayMode` pada `DrawingToolbar`.
- **Jaring Pengaman Exit Flush & Auto-Save Menyeluruh (`workspaceLifecycle.ts`):**
  - Menghubungkan mutasi internal chart (`viewport`, `rendererConfig`, `priceStyle`, `priceScale`, `paneLayout`, `indicator:*`, `activeCell`, `trackSizes`) ke `WorkspaceAutoSaveCoordinator` (debounce 1500ms) dan menambahkan jaring pengaman sinkron saat menutup aplikasi via `beforeunload` serta Tauri `onCloseRequested` (`executeExitFlush`, `handleWindowCloseRequest`, `resolvePendingWorkspaceOverride`).

### 🔄 Diubah (Changed)
- **Isolasi Domain Visual Global & Peningkatan Performa Drag Posisi (`rendererConfigSanitizer.ts`, `chartDrawingController.ts`, `priceScaleOverlayController.ts`):**
  - Memisahkan token tema global dari snapshot `rendererConfig` sel via `sanitizeRendererConfigForPersistence` / `sanitizeRendererConfigForApply` agar workspace lama tidak membekukan pergantian tema aplikasi.
  - Mempercepat drag posisi Long/Short dan alat gambar saat banyak indikator aktif melalui jalur `subscribeDraft()` berbasis *requestAnimationFrame* tunggal, memoized `activePlans`/`thesisCardGeometries`, pass tunggal `computeAllPositions()` dengan *dirty flag* di `PriceScaleOverlayController`, serta `WorkspaceAutoSaveCoordinator.triggerDeferred()` yang menunda pembangunan payload hingga debounce berakhir.
- **Klasifikasi & Fleksibilitas Simbol Trade Plan serta Helper Form Alert (`instrumentIdentity.ts`, `tradePlanFormService.ts`, `alertFormHelper.ts`):**
  - Memusatkan normalisasi token instrumen (`normalizeInstrumentToken`, `resolveCanonicalInstrumentSymbol`, `buildSymbolSuggestionList`) dan ekstraksi utilitas form alert (`alertFormHelper.ts`) untuk parsing input harga manual multi-format dan isolasi harga referensi antar koin.

### 🐛 Diperbaiki (Fixed)
- **Sinkronisasi Simbol & Branch Edit pada Tab Trade Plan:**
  - Menghindari injeksi paksa `| Symbol | BTCUSDT |` saat berpindah dari Form kosong ke mode Teks (`resolveSubModeTransition`), mendukung format simbol fleksibel (`ETH/USDT`, `binance:SOL/USDT.P`, base pendek seperti `eth`), dan melepas penguncian edit plan lama (`resolveTradePlanCommitAction`) ketika pengguna mengganti simbol target ke koin lain.
- **Input Manual Price Alert & Isolasi Harga Simbol pada `CreateAlertModal`:**
  - Memperbaiki input harga manual agar mendukung pemisah desimal titik/koma, pemisah ribuan, serta awalan/akhiran mata uang (`$`, `Rp`, `USDT`, `IDR`), mencegah pembaruan ticker live menimpa input pengguna melalui `buildAlertModalInitSignature`, mengisolasi harga pasar referensi per simbol agar harga chart aktif tidak bocor ke simbol lain (`resolveAlertReferenceMarketPrice`), dan menyesuaikan format simbol mata uang kuotasi (`formatPriceWithQuoteSymbol`).
- **Ketahanan Lifecycle, Flush Perpindahan Sel & Kebersihan Memori (Audit ADR-0023):**
  - Memastikan `ChartDrawingController` mem-flush gambar sel lama seketika saat event `cell:active` berpindah, menghormati geseran separator pane manual terhadap guard `ensurePane`, menjaga keakuratan *fingerprint* awal pemuatan workspace, serta membersihkan timer, promise waiter, dan listener secara deterministik saat `destroy()` / unmount.

## [0.42.0] - 2026-11-11

### 🚀 Ditambahkan (Added)
- **Integrasi Tab Persisten `Plan` di Panel Kanan & Edit Form 2-Arah (`TradePlanTab.svelte`, `tradePlanFormService.ts`):**
  - Memindahkan alur pembuatan dan penyuntingan Trade Plan dari modal sementara (`ImportPlanModal`) ke tab persisten **`Plan`** di panel kanan (`RightDockRail`) dengan 3 sub-mode tersinkronisasi: **Form** terstruktur, **Teks Markdown 2-arah lossless**, dan **Riwayat (Trade Plan Vault)**.
  - Mendukung **Edit In-Place Atomik** (`updatePlan` pada `TradingPlanLifecycle` & `ChartDrawingController`) langsung dari tombol Edit di tab `Layers` atau `FloatingThesisCard` dengan penguncian simbol *read-only*, pemeliharaan koordinat stage, rekonsiliasi auto-alerts (`reconcilePlanAlerts`), dan transaksi undo/redo `'update_multi_position'`.
  - Dilengkapi *dirty guard* banner (**"Level di chart berubah"** + `[Muat dari chart]`) saat anchor chart digeser di tengah penyuntingan form, resizer lebar panel adaptif dengan dukungan keyboard (`panelResizeHelper.ts`), serta pintasan eksekusi cepat **`Ctrl + Enter`** (`commit-trade-plan`).
- **Koleksi 31 Preset Tema Jawa & Token Kontras Adaptif WCAG 2.1 AA (ADR-0022):**
  - Menambahkan **31 preset tema bawaan bernuansa budaya Jawa** melalui builder `createBuiltInPreset` di `themes.ts` (13 tema gelap: `Pundi Arta`, `Samodra Wengi`, `Undhuh Dana`, `Segara Jero`, `Getih Segara`, `Tutup Sasi`, `Kilat Wengi`, `Tengah Wengi`, `Surya Baskara`, `Sapu Tirta`, `Rame Sore`, `Ayem Tentrem`, `Wates Dhuwur`; dan 18 tema terang: `Ngrembaka`, `Kopi Tubruk`, `Geni Mrengkang`, `Rega Pasar`, `Watu Putih`, `Laku Batin`, `Pasar Esuk`, `Gading Ijo`, `Sekar Jambon`, `Kuning Kunir`, `Mas Kencana`, `Wangsit Lembah`, `Dana Lestari`, `Peken Ijo`, `Paring Eling`, `Lembayung Awan`, `Kopi Klotok`, `Banyu Segara`), sehingga total registri resmi meningkat menjadi **37 preset** (18 Gelap & 19 Terang).
  - Memperkenalkan kontrak token foreground adaptif berbasis rasio kontras WCAG 2.1 (`--on-brand-primary`, `--on-bull-color`, `--on-bear-color`) serta kalkulasi `--bull-text` *Hybrid Semantik* (`resolveContrastTextColor` dan `resolveReadableBullText` di `colorUtils.ts`) yang menjamin rasio kontras minimum `>= 4.5:1` di seluruh preset bawaan maupun palet kustom pengguna.
  - Menambahkan bilah pencarian instan tema (`themeSearchQuery`) beserta `.btn-reset-filter` dan outline kontras swatch pada `AppearanceTab.svelte`.

### 🔄 Diubah (Changed)
- **Evolusi Preset `red_folder` Menjadi Warta Abang (Amandemen ADR-0016 §2):**
  - Mengonversi skema warna *Red Folder News* menjadi **Warta Abang** (`#EAEAE5` background, `#4E1112` text, `#CF9F9F` bullish, `#941B1E` bearish) sambil mempertahankan ID kanonikal `'red_folder'` demi kompatibilitas mundur penuh.
- **Kebijakan Akses Tunggal & Modularisasi Panel Kanan (`WatchlistPanel.svelte` -> `right-dock/`, `trade-plan/`):**
  - Menghapus `ImportPlanModal.svelte`, tombol duplikat di `Header.svelte` / `DrawingToolbar.svelte`, serta baris tab ganda di `WatchlistPanel.svelte`; pemicu `Ctrl + Shift + P` dan *Smart Canvas Paste* kini bermuara langsung ke tab `Plan` di panel kanan.
  - Memecah komponen monolitik menjadi modul terpisah (`WatchlistTab.svelte`, `AlertsTab.svelte` dengan langganan ticker terisolasi, `LayersTab.svelte`, serta sub-komponen `trade-plan/`).
- **Sinkronisasi Dokumentasi `README.md`:**
  - Memperbarui dokumentasi utama (`README.md`) mencakup fitur v0.33–v0.42 (Multi-Aset Yahoo Finance, Deep Stream Health Guard, Dual-Entry, Right-Dock `Plan` Tab, 37 Preset Tema, cheatsheet pintasan terbaru, dan daftar lengkap ADR 0001–0022).

### 🐛 Diperbaiki (Fixed)
- **Round-Trip Markdown & Konsistensi Kontras Lintas Tema:**
  - Memperbaiki parsing bullet list sebelum `key: value`, mempertahankan label `ContextZone` verbatim, menjaga `preservedEntryLabels` untuk `E1`/`E2`, serta mencegah `probabilityNotes` menyisipkan label `'Sedang'` secara paksa.
  - Menstandarkan fallback CSS `--on-brand-primary`, `--on-bull-color`, dan `--on-bear-color` di 14 komponen UI Svelte serta memusatkan token `--bull-text`, `--status-warn`, dan `--status-danger` di `theme.css` dan `themeEngine.ts`.

## [0.41.0] - 2026-11-10

### 🚀 Ditambahkan (Added)
- **Modul Deep Stream Health Guard (`streamHealthGuard.ts`):**
  - Membungkus seluruh `DataProvider` Vela melalui `wrapProviderWithStreamGuard()` dan `StreamGuardCoordinator` tanpa memodifikasi paket `@luxalgo/vela`, lengkap dengan watchdog stream diam (30 detik), `reconnectAll()`, serta verifikasi ulang tail candle REST (`Illiquid-Pair Tail Verification Guard`) untuk membedakan pair sepi likuiditas dari koneksi putus.
  - Menyediakan `createPollingSubscription()` dengan *in-flight lock* anti-tumpang-tindih, *exponential backoff*, dan pelaporan status langsung ke Guard.
- **Paritas Penuh Datafeed Multi-Bursa (`Hyperliquid`, `Coinbase`, & `Custom Node`):**
  - `HyperliquidAdapter`: Mendukung normalisasi perp (`BTCUSDT` -> `BTC`) maupun spot ber-slash (`PURR/USDC`), batch ticker `metaAndAssetCtxs` + `spotMetaAndAssetCtxs`, dan pengambilan candle historis `candleSnapshot` via `POST /info`.
  - `CoinbaseAdapter` & `normalizeCoinbaseProductId`: Mendukung format produk `BASE-QUOTE`, pencegahan duplikasi akhiran `-USD-USD`, dan paginasi candle terurut menaik.
  - `CustomFeedProvider` & `CustomFeedAdapter`: Mendukung node REST/WebSocket kustom berformat array `[[t,o,h,l,c,v]]`, object array, maupun wrapper objek dengan sinkronisasi dinamis dan *hot-reload* signature di `ChartSessionController`.
- **Guard Jam Bursa Yahoo Finance (ADR-0021 §6):**
  - Menambahkan `isYahooMarketActive()` untuk membatasi polling berkala `YahooFinanceProvider` hanya saat jam perdagangan resmi IDX (`.JK`/`^JKSE`), COMEX Futures (`=F`), dan indeks/ekuitas AS untuk menghindari *rate-limit* 429.

### 🔄 Diubah (Changed)
- **Resiliensi Klien HTTP, Telemetri, & Pemulihan Stream UI:**
  - `universalFetch()` (`httpClient.ts`) kini menegakkan `timeoutMs` nyata via `AbortController` + `Promise.race` pada fallback non-Tauri dan mendukung metode `POST` beserta body JSON.
  - `TelemetryService` menguji endpoint ping asli untuk `hyperliquid`, `coinbase`, dan `yahoo`; `SymbolSearchEngine` mendukung filter chip `hyperliquid`, `coinbase`, serta `custom-*`.
  - `MarketFeedService` mengagregasi status kesehatan WebSocket grafik (`chartStreamHealth`) bersama status REST watchlist, mengisolasi cache ticker per provider (`getCachedTicker`), dan tetap menghidrasi adapter `custom-*` serta memicu `pollTick()` di jalur Tauri saat `setActiveProvider()`.
  - Tombol **"Coba Ulang"** (`Chart.svelte`) dan event jaringan OS `'online'` (`ChartSessionController`) kini menyambung ulang stream WebSocket aktif dan memicu `orchestrator.healGap()`.

### 🐛 Diperbaiki (Fixed)
- **Candle Freeze, Hilangnya Countdown Timer, & Kegagalan Reconnect Bitunix (`bitunixProvider.ts`, `bitunixAdapter.ts`):**
  - Memperbaiki pembekuan candlestick dan hilangnya timer bar aktif (khususnya pair perpetual Bitunix seperti `ETHUSDT`) dengan mengimplementasikan WebSocket publik `wss://fapi.bitunix.com/public/`, heartbeat ping/pong, sintesis *forming candle* dari `/futures/market/tickers`, penanganan rollover bar `ts` UTC/1w/1M, protokol `fallbackHealthy` anti-flicker/anti-stuck, serta migrasi `BitunixAdapter.fetchCandles()` ke endpoint resmi `/futures/market/kline` (menggantikan endpoint 404 `/tradingview/history`).
- **Routing Futures `.P`, Normalisasi Prefix/Spasi Simbol, & Hardening CI Rilis:**
  - Memastikan simbol `.P` (termasuk input berspasi) pada `BinanceAdapter` diarahkan ke `https://fapi.binance.com/fapi/v1/klines` tanpa sufiks `.P`, `resolveVelaSymbolKey()` menghormati prefix `provider:` dan menormalkan spasi/delimiter ke `custom_*`, serta memperbaiki *race condition* snapshot asinkron pada registrasi `custom-*` di `ChartSessionController`.
  - Memperkuat workflow CI rilis Ubuntu (`release.yml`) dengan dependensi `libfuse2` dan `patchelf`.

## [0.40.1] - 2026-11-09

### 🐛 Diperbaiki (Fixed)
- **Eliminasi False-Positive Korelasi Benchmark pada Trade Plan Parser:**
  - Menutup celah di mana rencana trading yang memuat narasi korelasi instrumen benchmark makro (contoh: *"Korelasi benchmark BTCUSDT"*) salah dikenali sebagai trading plan BTCUSDT dan memicu perpindahan workspace (*auto-switch*) secara paksa.
  - Memperkenalkan algoritma ekstraksi simbol bertingkat (*multi-tier*) dengan guard konteks (`isBenchmarkContext`) yang secara cerdas mendeteksi dan mengabaikan penyebutan korelasi, benchmark, maupun instrumen pembanding (`relative to`, `sebagai benchmark`, `vs`).
  - Memastikan fallback deterministik ke simbol chart aktif (`activeSymbol`) jika trading plan tidak mencantumkan nama koin atau hanya menyebutkan benchmark pembanding.
  - Menambahkan lencana visual transparan target simbol (`.status-preview-pill.symbol-pill`) pada modal Import Trading Plan agar pengguna dapat memverifikasi instrumen target sebelum diterapkan ke chart.

## [0.40.0] - 2026-11-09

### 🚀 Ditambahkan (Added)
- **Dukungan Multi-Aset Yahoo Finance & Dynamic Feeder Context (ADR-0021):**
  - **Integrasi Feed Multi-Aset Gratis:** Mendukung data pasar non-kripto gratis tanpa API key untuk Saham Indonesia/IDX (`*.JK`), Indeks Saham AS (`^IXIC`, `^NDX`, `QQQ`), dan Komoditas riil berdenominasi USD (`GC=F` Emas dan `SI=F` Perak).
  - **Dynamic Feeder Routing & Provider Context:** Pengalihan provider aktif secara otomatis mengikuti instrumen yang dipilih tanpa perlu konfigurasi manual di Pengaturan.
  - **Lencana Status Keterlambatan (Delayed 15M):** Penanda visual transparan `DELAYED 15M` pada Header dan Status Bar saat feed instrumen Yahoo aktif dengan pembatasan polling cerdas untuk mencegah rate limiting.
  - **Client-Side Candle Resampling:** Mesin resampling lilin otomatis untuk menghasilkan timeframe 2 Jam (2H) dan 4 Jam (4H) dari data basis 1 Jam Yahoo Finance.
  - **Symbol Aliasing Engine & Offline Registry Sub-10ms:** Pencarian cerdas alias simbol populer (`GOLD`/`XAUUSD` -> `GC=F`, `NASDAQ` -> `^IXIC`, `BBCA` -> `BBCA.JK`).
  - **Kategori Aset & Filter USD:** Tab navigasi kategori aset (`Semua Aset`, `Kripto`, `Saham Indo (IDX)`, `Komoditas & Indeks`) serta filter denominasi `USD ($)` pada modal pencarian simbol.

### 🐛 Diperbaiki (Fixed)
- **Multi-Pane Gesture Drawing pada Sub-Pane Indikator (Volume & Osilator):**
  - Mengatasi masalah di mana hasil gestur gambar teknikal (*draw by holding*) tidak muncul saat digambar di sub-pane bawah (Volume dan Stochastic Oscillator).
  - Menetapkan resolusi pane dinamis (`targetPaneId`) dan memproyeksikan anchors ke data-space sub-pane terkait secara presisi tanpa terpotong (*clipped out*).
  - Mengisolasi wick snapping hanya untuk lilin harga pada pane utama (`'price'`) dan mengaktifkan dukungan *scribble to erase* multi-pane.

## [0.39.0] - 2026-11-08

### 🚀 Ditambahkan (Added)
- **Modul Inti Identitas Instrumen Kanonikal & Venue Capability Guard (`instrumentIdentity.ts`):**
  - Titik tunggal kebenaran (SSOT) untuk parsing simbol, pemisahan base/quote/contractType, pembersihan sufiks derivatif (`.P`, `-PERP`, `PERP`), dan normalisasi delimiter (`[-_/]`).
  - Resolusi kunci penyimpanan gambar (`resolveDrawingStorageKey`) dan format simbol bursa Vela (`resolveVelaSymbolKey`) yang deterministik dan bebas inkonsistensi huruf besar/kecil.
  - Guard routing bursa otomatis (`routeVenueForSymbol`) yang menyatukan aturan penentuan bursa (Indodax untuk IDR, Bitunix untuk kontrak `.P`, Binance untuk USDT/USDC, Hyperliquid, dan Coinbase).
- **Mesin Lifecycle Workspace & Comprehensive Auto-Save Guard (`workspaceLifecycle.ts`):**
  - Pipeline pemuatan workspace terstruktur (`executeWorkspaceLoadPipeline`) dengan proteksi double-barrier clean-slate, pemulihan indikator Pine deterministik dengan inputs & props lengkap, restorasi skala harga & bobot pane, serta rekonstruksi rencana perdagangan (#116).
  - Koordinator auto-save ber-debounce (`WorkspaceAutoSaveCoordinator`) dengan dirty-checking komprehensif untuk mencegah race-condition I/O penyimpanan.
  - Perluasan polimorfik `computeWorkspaceFingerprint` di `workspaceService.ts` untuk melacak seluruh 15 dimensi state workspace (`paneWeights`, `priceScaleState`, `priceStyle`, `barSpacing`, `showVolume`, `activeRightDockPanel`, `syncConfig`, `activePlans`, `showThesisCards`).
- **Mesin Tema Terpadu & Memori Preset Kanvas Independen (`themeEngine.ts`):**
  - Intent reducer murni (`transitionThemeState`) dan perakit CSS bundle headless (`assembleThemeCssBundle`) untuk penanganan tema aplikasi dan kanvas chart.
  - Memori preset decoupled yang mempertahankan pilihan tema mode gelap (`activeDarkChartPreset`) dan mode terang (`activeLightChartPreset`) secara independen saat `syncChartWithAppTheme === false`.
- **Mesin Presentasi Kartu Tesis & Layout Kanvas 2D Terpadu (`thesisOverlayEngine.ts`):**
  - Penyatuan model data presentasi dan tata letak kanvas 2-pass antara kartu tesis apung (`FloatingThesisCard.svelte`), panel samping snapshot (`renderDedicatedThesisSidePanel`), dan snapshot kanvas langsung (`drawThesisCardOnCanvas`).
- **Modul Tata Kelola Rencana Perdagangan Mandiri (`tradingPlanLifecycle.ts`):**
  - Pemisahan siklus hidup rencana perdagangan, sinkronisasi alert otomatis, persistensi vault, dan kalkulasi risiko dinamis melalui abstraksi port/adapter `TradingPlanHostPort`.

### 🔄 Diubah (Changed)
- **Pembersihan Logika Imperatif & Timer Soup di `+page.svelte`:**
  - Mengeliminasi cascading timeouts acak (`setTimeout(150)`, `setTimeout(100)`, `setTimeout(600)`) pada pemuatan workspace dan menggantinya dengan pipeline terstruktur berbasis Promise.
  - Menyederhanakan penanganan siklus tema dari ~85 baris mutasi DOM ad-hoc menjadi pemanggilan deklaratif `applyThemeCssBundle()`.
- **Refactoring Antarmuka Pengaturan Tema (`AppearanceTab.svelte`):**
  - Mengganti perulangan fallback 6x manual saat menghapus preset pengguna dengan resolver transisi tema terpadu.

### 🐛 Diperbaiki (Fixed)
- **Penyelarasan Pencocokan Simbol pada Alert & Skala Harga:**
  - Menutup bug di mana alert yang dibuat pada simbol ber-prefix atau berformat non-standar (seperti `BINANCE:BTCUSDT`, `BTC-PERP`, atau `BTC/USDT`) gagal terpicu pada `alertService.ts` atau tidak muncul pada garis sumbu harga di `priceScaleOverlayController.ts`.
- **Pencegahan Silent State Loss pada Auto-Save Workspace:**
  - Menutup celah di mana perubahan pada `activePlans` (Multi-Target Trading Plans), bobot pane, atau skala harga diabaikan oleh auto-save guard karena tidak tercakup dalam perhitungan fingerprint sebelumnya.
- **Eliminasi Canvas Drag Drift pada Rencana Perdagangan Dual-Entry:**
  - Menutup bug pergeseran koordinat delta saat memindahkan kotak posisi Dual-Entry (E1 & E2) dan kotak Entry Zone di kanvas chart.
- **Konsistensi Visual Kartu Tesis pada Snapshot:**
  - Memulihkan pil level E1 & E2, lencana epistemik, dan skor konfluensi setup yang sebelumnya hilang pada beberapa mode rendering snapshot ultra-HD.

## [0.38.1] - 2026-11-06

### 🔄 Diubah (Changed)
- **Visualisasi Kotak Gambar Transparan 100% dengan Teks di Tengah Kanvas:**
  - Menyetel latar belakang seluruh kotak non-posisi (`type: 'box'`) menjadi 100% transparan (`fillColor: 'transparent'`), menghilangkan arsiran warna padat sehingga candlestick di belakangnya terlihat jernih dan bebas gangguan visual.
  - Mempertahankan garis border luar (`lineColor`) dengan ketebalan 1px yang tegas sesuai polaritas zona (hijau untuk *bullish*, merah muda untuk *bearish*, dan abu-abu untuk *neutral*).
  - Menyelaraskan teks label pada kotak Context Zone (FVG, OB, IDM, Supply, Demand) dan kotak proyeksi Entry Zone tepat di tengah-tengah area kotak secara horizontal maupun vertikal (`align: 'center'`, `halign: 'center'`, `valign: 'middle'`).
  - Menambahkan pengaman sanitasi pada `createDrawing` dan listener mutasi `handleDrawingMutated` pada `chartDrawingController.ts` agar seluruh gambar bertipe `box` (baik dari parsing plan, gesture recognition, maupun perkakas gambar manual) otomatis mengadopsi gaya transparan 100% dan teks di posisi tengah.
  - Mempertahankan visualisasi kotak posisi Long dan Short (`type: 'position'`) dengan warna latar rasio risiko/imbalan bawaan mesin grafik.

## [0.38.0] - 2026-11-05

### 🚀 Ditambahkan (Added)
- **Dukungan Skema Dual-Entry (E1 Aggressive & E2 Moderate) dan Blended Entry (ADR-0020):**
  - Mengurai struktur rencana perdagangan SMC v2 / Anti-Front-Run (`Render-1.md`) dengan dua level masuk terpisah: `Entry 1 (Aggressive)` (proximal edge POI dengan front-run buffer) dan `Entry 2 (Moderate)` (50% CE/MT atau area pasca-sapuan likuiditas IDM).
  - Ekstraksi bobot posisi per entri (misal `0.4` dan `0.6`) dari formula baris `Entry` atau persentase alokasi, serta perhitungan otomatis harga *Blended Entry* tertimbang jika baris Entry tidak dicantumkan.
  - Dukungan parsing R-multiple multi-acuan (`rMultipleByEntry`) untuk pelaporan R terpisah pada level Blended vs Entry 1.
  - Ekstraksi persentase risiko `riskPercent` (`1.20%`) dan skor konfluensi `confluenceScore` (`4/5`).
- **Proyeksi Kotak Arsiran Entry Zone pada Kanvas Grafik:**
  - Menggambar kotak arsiran transparan (*Entry Zone Box*) di antara `min(E1, E2)` dan `max(E1, E2)` dengan palet warna terisolasi yang selaras dengan bias posisi (`ENTRY_ZONE_STYLES.bull` atau `.bear`).
  - Mengikat siklus hidup kotak Entry Zone ke dalam `planId` dan transaksi undo/redo atomik (`Ctrl+Z`).
- **Plan-Linked Auto-Alerts Komprehensif untuk Seluruh Level Entri:**
  - Memasang alert otomatis seketika untuk titik Blended Entry, Level Entry 1, dan Level Entry 2, berdampingan dengan Stop Loss dan seluruh Target Profit (TP1..TPn).
  - Sinkronisasi otomatis nilai target alert saat pengguna menggeser kotak posisi di kanvas.
- **Peningkatan Visual Floating Thesis Card & Import Plan Modal:**
  - `FloatingThesisCard.svelte`: Menampilkan pil level E1 & E2 beserta bobot dan harga, lencana skor konfluensi setup (`4/5`), dan persentase risiko (`1.20%`).
  - `ImportPlanModal.svelte`: Menampilkan kartu mini preview E1 & E2 dan mendeteksi status pasar *"Di Dalam Entry Zone (Menjemput Limit)"*.
  - `chartSnapshotService.ts`: Menyertakan pil level E1 & E2 serta lencana skor konfluensi pada kartu tesis snapshot canvas ultra-HD.
- **Pencatatan Dokumen Arsitektur & Kamus Domain:**
  - Menambahkan ADR resmi `docs/adr/0020-dual-entry-blended-trading-plan-and-entry-zone-projection.md`.
  - Menambahkan definisi istilah kanonikal *Dual-Entry Plan* dan *Blended Entry* pada `GLOSSARY.md`.

### 🐛 Diperbaiki (Fixed)
- **Pembersihan False Positive Parser Rencana Perdagangan:**
  - Membatasi pencocokan kata kunci `Definisi` agar tidak lagi salah menangkap kata turunan seperti *"terdefinisi jelas"* pada daftar skor konfluensi.
  - Memperbaiki regex `stripInlineMarkdown()` agar tidak memotong konstanta bergaris bawah seperti `BULL_OB` dan `BEAR_OB`.
  - Menyaring zona konteks fiktif yang berasal dari narasi aksi harga ("turun ke") atau bagian kesimpulan/invalidasi.

## [0.37.0] - 2026-11-04

### 🚀 Ditambahkan (Added)
- **Ekstraksi POI-Only Context Zone & Polaritas Warna Mandiri (Zone Polarity):**
  - Mesin parser `planParserService.ts` kini memindai zona FVG, Order Block (OB), Inducement (IDM), Demand, dan Supply berbasis klausa anchor POI dan mengabaikan rentang non-POI (seperti Dealing Range makro dan teks narasi trigger).
  - Standarisasi format penamaan label ringkas pada Context Zone: `<TF> <kind> <polarity>` (contoh: `4H OB Bear`, `1H FVG Bull`, `15m OB Bull`, `IDM`).
  - Menambahkan tipe `ZonePolarity` (`bull` / `bear` / `neutral`) dan fungsi inferensi `inferZonePolarity()`.
- **Transparansi Optik Ultra-Rendah pada Objek Gambar Zona:**
  - Mengurangi opasitas isian (*fill alpha*) menjadi `0.04` dan garis batas (*border alpha*) menjadi `0.25` pada `chartDrawingController.ts`, mencegah tabrakan visual dan blok warna padat saat banyak zona bertumpuk (*stacked*).
  - Pewarnaan kotak zona mengikuti polaritas mandirinya (Bullish/Demand hijau `#00FF88`, Bearish/Supply pink `#FF69B4`, IDM/Netral abu-abu `#A0A0A0`), terlepas dari bias arah posisi induk.
- **Ekstraksi Status Setup & Kesimpulan Komprehensif:**
  - Menangkap atribut `Status Setup` (misalnya `PENDING (Conditional)`) dan menampilkannya sebagai lencana visual di header `FloatingThesisCard` dan dialog `ImportPlanModal`.
  - Memperluas ekstraksi kesimpulan untuk mengenali `Confidence Level` (beserta catatan narasi) dan `Invalidasi & Skenario Flip`.
  - Mendukung blok multiline `Definisi & Kalkulasi R`.

### 🔄 Diubah (Changed)
- **Sanitasi Tipografi Markdown pada Tesis & Snapshot:**
  - Fungsi `stripInlineMarkdown()` membersihkan karakter asterisk formatting (`**`) dan backtick tanpa merusak penanda epistemik `[FAKTA]`, `[INFERENSI]`, dan `[SPEKULASI]`.
  - Memperbarui `FloatingThesisCard.svelte`, `ImportPlanModal.svelte`, dan `chartSnapshotService.ts` agar badge dan pill zona menggunakan warna polaritas mandiri masing-masing zona.
  - Memperbarui kamus kanonikal `GLOSSARY.md` dengan entri `Context Zone` dan `Zone Polarity`.

## [0.36.0] - 2026-11-03

### 🚀 Ditambahkan (Added)
- **Memori Preset Tema per Mode, Thesis Card Dominan Chart, Trade Plan Vault & Auto-Alert (ADR-0019):**
  - Menambahkan memori preset tema chart per mode (gelap/terang), penanganan palet kustom, dan utilitas warna (`themes.ts`, `defaults.ts`, `colorUtils.ts`, `AppearanceTab.svelte`).
  - Memperluas tipe dan layanan persistensi agar Trade Plan Vault dan pengaturan bertahan setelah aplikasi dimulai ulang.
  - Menambahkan alert harga otomatis dari rencana perdagangan (`alertService.ts`).

### 🔄 Diubah (Changed)
- Memperbarui `chartDrawingController`, `priceScaleOverlayController`, dan `chartSnapshotService` untuk thesis card, auto-alert, dan overlay snapshot.
- Menyesuaikan `Chart.svelte`, `FloatingThesisCard`, `ImportPlanModal`, `SnapshotPreviewModal`, `WatchlistPanel`, dan `+page.svelte`.
- Mendokumentasikan keputusan di `docs/adr/0019-*` dan memperbarui `GLOSSARY.md`.

### 🐛 Diperbaiki (Fixed)
- Memperbaiki `ReferenceError` di `Chart.svelte`: helper `scheduleBadgePositionUpdate` dipulihkan dan mendelegasikan ke `priceScaleOverlayController.scheduleUpdate()`.

## [0.35.1] - 2026-11-03

### 🔄 Diubah (Changed)
- **Perombakan UI/UX Pengaturan Tema & Pemisahan Domain Aplikasi vs Chart (`AppearanceTab.svelte`):**
  - Menyederhanakan menu pengaturan tema menjadi 3 bagian terstruktur: **Pusat Kendali Tema** (2 kartu domain berdampingan untuk Tema Aplikasi dan Tema Kanvas Chart), **Galeri Preset Tema & Candlestick** dengan tombol aksi langsung (`Pakai di Aplikasi` & `Pakai di Chart`), serta **Studio Kustomisasi Tema** terpadu.
  - Menghapus kontrol "Target Penerapan Klik Kartu" yang membingungkan dan menggabungkan pengaturan warna candlestick, warna dasar permukaan UI, serta latar belakang kanvas chart ke dalam satu studio kustomisasi.

### 🐛 Diperbaiki (Fixed)
- **Sinkronisasi Repaint Kanvas WebGL2 & Pemulihan Warna Tema Gelap/Terang (`chartSessionController.ts`, `+page.svelte`):**
  - Memperbaiki bug warna tema terang pada kanvas chart yang tertinggal saat berpindah kembali ke tema gelap dengan memperbarui `layout` (`background`, `textColor`, `borderColor`), `crosshair`, properti `r.scene`, serta memicu `r.scheduler.invalidate(7)` pada `setTheme()`.
  - Memperbaiki `handleCycleColorMode()` di Header agar menyinkronkan `chartThemePreset` saat mode sinkron aktif dan membersihkan override `customPalette` yang menahan warna lama.
  - Memperluas `buildCustomPaletteFromPreset()` di `themes.ts` agar mendukung ID preset tema kustom pengguna (`user:*`).

## [0.35.0] - 2026-11-03

### 🚀 Ditambahkan (Added)
- **Live Theme Preview & Binary Mode Alignment (#161):**
  - Saat `syncChartWithAppTheme` nonaktif, pemilihan tema aplikasi lawan mode otomatis menyelaraskan `colorModePreference` dan preset aktif, dengan live preview instan ke DOM dan kanvas WebGL2.
- **In-Place Palette Editing & Safe Preset Forking (#162):**
  - Tombol "Edit Warna" (ikon Palette) ditambahkan pada kartu tema di AppearanceTab. Untuk tema pengguna: mode *in-place update* dengan banner "Simpan Perubahan ke Tema Ini" + "Batal". Untuk tema resmi: *fork* ke Palet Kustom Studio.
- **Canvas Watermark Control (#163):**
  - Toggle "Watermark Simbol di Kanvas" ditambahkan di seksi Tema Kanvas Chart pada AppearanceTab, menyinkronkan prop `showWatermark` ke `setWatermarkVisible()` di engine WebGL2 Vela.

### 🔄 Diubah (Changed)
- **Chart Context Menu Pruning (#159):**
  - Opsi "Pengaturan Grafik (Warna & Lilin)" dihapus dari klik kanan kanvas. Pengaturan visual lilin hanya diakses via `SettingsModal`. Menu konteks murni aksi analitikal (Alert, Garis Horizontal, Salin Harga, Reset Skala).
- **Workspace Auto-Save Guard & Quiet Debounce (#160):**
  - `computeWorkspaceFingerprint` (deep equality hash) ditambahkan ke `workspaceService.ts`. Debounce diperpanjang ke 3500ms. Log spam auto-save disenyapkan. Terminal kini tenang dan hemat I/O disk.
- **ADR 0018 & Spec #158:**
  - Dokumentasi keputusan desain live theme preview, context menu pruning, in-place palette editing, watermark control, dan auto-save guard.

## [0.34.1] - 2026-11-02

### 🐛 Diperbaiki (Fixed)
- **Koreksi Parameter Ordinat `lineTo` pada Helper Kanvas `drawRoundedRect`**:
  - Memperbaiki galat *runtime error* (`lineTo@[native code]: TypeError: Not enough arguments`) di WebView Tauri (WebKit) saat mengambil screenshot grafik dengan *price scale badges* atau *thesis cards*.
  - Menyelaraskan panggilan `ctx.lineTo(x, y + radius.tl)` dengan kontrak spesifikasi W3C Canvas 2D pada kedua cabang kurva (`arcTo` dan fallback `quadraticCurveTo`).
  - Menambahkan *strict mock test suite* pada `tests/screenshotCanvasRuntimeErrorBugRepro.test.ts` untuk memvalidasi pemenuhan jumlah argumen Web IDL canvas di lingkungan WebKit desktop.

## [0.34.0] - 2026-11-02

### 🚀 Ditambahkan (Added)
- **Deep Module WorkspaceShell (`workspaceShellService.ts`) (#152, #154)**:
  - Modul tunggal berarsitektur mendalam yang mengendalikan rel bilah gambar kiri (drawing toolbar), dock panel drawer kanan (watchlist, alerts, object tree), serta transisi mode workspace (`terminal` | `pine`).
  - Menyatukan sistem persistensi `localStorage` (`trawangan_left_rail_collapsed` dan `trawangan_right_dock_state`) dengan validasi parsing JSON yang aman dan toleran terhadap kegagalan.
  - Memberikan antarmuka reaktif tunggal untuk `+page.svelte` dan `RightDockRail.svelte`, mengeliminasi overhead pub/sub subscription ganda menjadi satu aliran state terpadu.
- **Suite Pengujian Komprehensif WorkspaceShell (`tests/workspaceShell.test.ts`) (#154)**:
  - Menguji siklus hidup rel bilah kiri, tab switching dock kanan (1-klik ganti tab, click-to-close, hider chevron toggle), transisi mode terminal/pine, serta pemulihan persistensi pada instansiasi baru.

### 🔄 Diubah (Changed)
- **Konsolidasi Single Source of Truth Keyboard Shortcuts (`commandDispatcher.ts`) (#152, #153)**:
  - Glosarium pintasan keyboard lengkap (`SHORTCUT_GLOSSARY`) dan helper filter kategori dipindahkan langsung ke dalam `commandDispatcher.ts`.
  - Mengeliminasi modul adapter dangkal `shortcutService.ts` dan menyerap seluruh unit test pintasan ke dalam `commandDispatcher.test.ts`.
  - Konsumen modal cheatsheet (`ShortcutCheatsheetModal.svelte`) dan tab bantuan (`HelpTab.svelte`) kini langsung terhubung ke `commandDispatcher`.
- **Penyatuan Engine Kompositor Snapshot Kanvas 2D (`chartSnapshotService.ts`) (#152, #155, #156)**:
  - `chartSnapshotOverlayService.ts` diserap seutuhnya ke dalam `chartSnapshotService.ts`, membentuk deep module komposisi snapshot tunggal yang bebas ketergantungan fragmen eksternal.
  - Penyatuan engine visual trading plan (lencana bias Bullish/Bearish, probabilitas setup, parameter entry, pills context zone FVG, skenario pembatalan bergaris putus-putus, target likuiditas berjenjang dengan lencana +R, dan catatan risiko) antara kartu mengambang (floating card) dan panel samping berdedikasi (side-panel).
  - Helper 2D kanvas (`colorToRgba`, `wrapCanvasText`, `drawRoundedRect`, `drawGripDots`) dienkapitulasi secara internal di dalam modul snapshot dan dihentikan dari kebocoran re-export publik.
  - `Chart.svelte` dan test suite snapshot kini mendelegasikan screenshot grafik langsung ke `chartSnapshotService`.

### 🐛 Diperbaiki (Fixed)
- **Pembersihan Dead Code & Pengetatan Seam Antarmuka (#154, #155)**:
  - Menghapus method `handleKeydown` yang tidak terpakai dari service layer toolbar (event keyboard kini 100% diproses melalui binding deklaratif `commandDispatcher`).
  - Mengeliminasi duplikasi implementasi `drawRoundedRect` antar-modul dan memperkuat ketahanan kanvas 2D dengan dukungan adaptif terhadap `ctx.roundRect`, `ctx.arcTo`, `ctx.quadraticCurveTo`, dan `ctx.rect`.
  - Menghapus 4 berkas service dan tes lama yang terfragmentasi (`shortcutService.ts`, `leftToolbarService.ts`, `rightDockService.ts`, `chartSnapshotOverlayService.ts`).

## [0.33.0] - 2026-11-02

### 🚀 Ditambahkan (Added)
- **Persistensi Gambar & Trade Setup Komposit Multi-Dimensi (#151)**:
  - **Kunci Gabungan Workspace-Scoped**: Mengaitkan penyimpanan gambar kanvas ke dimensi komposit `[workspaceId:providerId:symbol]` via `resolveDrawingKey`. Analisis teknikal pada Workspace A kini terisolasi penuh dari Workspace B meskipun memantau pasangan koin dan bursa yang sama.
  - **Serialisasi Metadata Trade Setup**: Payload basis data lokal SQLite / LocalStorage kini merekam seluruh `drawingMetadata`, daftar rencana trading aktif (`activePlans`), serta relasi `planDrawingIds`.
  - **Pembersihan State & Rekonstruksi Reverse Mapping**: Saat pemulihan gambar (`restoreDrawings`), memori lama di-reset secara bersih dan pemetaan balik `drawingPlanMap` (`drawingId -> planId`) direkonstruksi, menjamin penghapusan objek gambar di kanvas memicu sinkronisasi pembersihan kartu thesis dan plan terkait.
  - **Auto-Flush Atomik & Listener `beforeunload`**: Pemanggilan `flushDrawings()` dilakukan secara atomik sebelum pergantian simbol, bursa, atau workspace, serta terikat pada event `beforeunload` jendela aplikasi untuk mencegah setup hilang saat aplikasi ditutup mendadak.
  - **Pemuatan Ulang Reaktif Antar-Workspace**: Pergantian workspace kini otomatis memuat gambar target workspace secara instan meskipun simbol aktifnya tidak berubah.
  - **Clean Slate Workspace Baru**: Pembuatan workspace baru otomatis membersihkan kanvas aktif dan memori plan tanpa mewarisi coretan lama.
  - **Backward Compatibility Fallback**: Gambar warisan versi lama tanpa prefix workspace (`provider:symbol` dan `symbol`) tetap otomatis dimuat pada workspace default.
- **Tab Baru Tipografi & Skala Teks Antarmuka (`TypographyTab.svelte`) (#151)**:
  - **Pemisahan Khusus Pengaturan Teks**: Tab mandiri untuk konfigurasi font antarmuka UI Sans (`fontFamilyUi`), font monospace angka dan kode (`fontFamilyMono`), kerapatan UI (*compact*, *regular*, *comfortable*), dan skala font bebas.
  - **Kontrol Stepper & Slider Presisi**: Dilengkapi stepper tombol [-] / [+], range slider, dan input angka langsung dengan indikator persentase serta preset ukuran monitor (laptop 13-14", monitor 1080p, 2K, hingga 4K).
  - **Live Preview Tampilan Skala Nyata**: Kotak pratinjau real-time yang langsung merefleksikan perubahan jenis font dan ukuran teks sebelum disimpan.
- **Kontrol Garis Grid 3-Mode Langsung ke WebGL (#151)**:
  - **Selector Segmented Cepat**: Pilihan mode garis grid latar belakang (*Normal*, *Redup*, *Sembunyi*) langsung di tab Grafik tanpa perlu membuka dialog internal engine Vela.
  - **Integrasi WebGL Renderer**: Terhubung langsung ke properti garis horizontal dan vertikal kanvas grafik dengan kalkulasi opasitas dan warna yang tersentralisasi via `resolveEffectiveGridColor`.

### 🔄 Diubah (Changed)
- **Pelebaran & Tata Letak Modal Pengaturan (Settings Modal 920px) (#151)**:
  - Dimensi modal diperbesar dari 780px × 75vh menjadi **920px × 82vh** (lebar maksimal 94vw dan tinggi minimum 520px).
  - Lebar navigasi sidebar diperluas menjadi **210px**, memberikan ruang lapang saat menjelajahi tema dan studio warna.
- **Restrukturisasi Taksonomi & Pembersihan Menu Pengaturan (#151)**:
  - **Pembersihan Tab Tampilan (`AppearanceTab.svelte`)**: Murni berfokus pada Mode Warna (Gelap/Terang/Sistem), Studio Palet Candlestick, dan Galeri Preset Tema.
  - **Pusat Pengaturan Umum (`GeneralTab.svelte`)**: Menampung preferensi bahasa antarmuka, Timeframe Default aplikasi (`defaultTimeframe`), serta tombol penyimpanan otomatis workspace (`autoSaveWorkspace` dan `autoLoadLastWorkspace`).
  - **Pembersihan Tab Grafik (`ChartTab.svelte`)**: Menghapus opsi duplikat timeframe dan persistensi workspace yang kini tersentralisasi di tab Umum.
- **Isolasi Tema Trawangan dari Pembajakan Vela (Single Source of Truth) (#151)**:
  - Memutus listener `chart.onThemeSelect` dan menyembunyikan opsi `canvas.theme` dari dialog internal chart Vela (`setSettingsVisibility({ hidden: ['canvas.theme'] })`). Tema Trawangan menjadi satu-satunya otoritas pengatur warna grafik.

### 🐛 Diperbaiki (Fixed)
- **Pencegahan Race Condition Storage pada Transisi Konteks (#151)**:
  - Fungsi penanganan perubahan simbol, pergantian provider bursa, dan pembuatan workspace baru kini bersifat `async` dengan `await flushDrawings()`, mengeliminasi risiko penimpaan data akibat operasi penulisan disk asinkron.
- **Refactoring Standar Koding & Debt Teknis (#151)**:
  - Menyatukan ekspresi evaluasi ukuran font di `TypographyTab.svelte` ke satu reactive rune `$derived(effectiveFontSize)`.
  - Mengabstraksi setter context chart ke interface `DrawingContextResolvers` dan menstandardisasi penamaan variabel lokal menjadi deskriptif (`provider`, `normalizedSymbol`).

## [0.32.0] - 2026-11-02

### 🚀 Ditambahkan (Added)
- **Dekopling Tema Aplikasi vs Tema Kanvas Grafik (Dual-Theme Decoupling) (ADR 0017 & Issue #144)**:
  - **Pemisahan Independen App Theme & Chart Theme**: Memungkinkan pengguna memilih tema UI Shell/Aplikasi (`appThemePreset`) dan tema kanvas grafik (`chartThemePreset`) secara terpisah.
  - **Opsi Sinkronisasi Dua Arah (*Sync Chart with App Theme*)**: Toggle reaktif untuk otomatis menyelaraskan kanvas grafik dengan tema aplikasi aktif saat dinyalakan, atau membebaskan padanan tema saat dinonaktifkan (misal UI Shell gelap dengan kanvas grafik koran terang *Red Folder News*).
- **Studio Preset Tema Pengguna & Fitur "Save As" (#149)**:
  - **Simpan Tema Kustom Sebagai Preset**: Pengguna kini dapat menyimpan konfigurasi palet kustom sebagai preset tema baru milik sendiri (*User Theme Preset*) dengan nama unik, badge visual `[CUSTOM]`, dan identifikasi aman.
  - **Manajemen Lengkap Preset Kustom**: Fitur ganti nama (*Rename*), hapus (*Delete*), ekspor ke berkas JSON atau teks clipboard, serta impor preset secara instan dari dialog Appearance Settings.
  - **Injeksi Token CSS Dinamis**: Preset kustom otomatis menyuntikkan token warna `--bg-app`, `--bg-panel`, `--text-main`, dll. ke `:root` DOM host sehingga tampilan antarmuka selalu serasi.
- **System Theme Bridge & Header Color Mode Switcher (#148)**:
  - **Peralihan Mode Warna 1-Klik**: Tombol switcher cepat di bilah Header (`.color-mode-btn`) dengan ikon reaktif (*Moon* untuk Gelap, *Sun* untuk Terang, *Monitor* untuk Sistem).
  - **Integrasi Preferensi Perangkat/OS**: Opsi mode `system` mendeteksi dan merespons perubahan mode sistem operasi secara *real-time* via `window.matchMedia('(prefers-color-scheme: dark)')`.
  - **Asosiasi Preset Default Per-Mode**: Pengguna dapat menetapkan preset spesifik untuk mode gelap (`darkThemePreset`) dan mode terang (`lightThemePreset`) yang akan aktif otomatis saat berganti mode.
- **Background Alert Engine & Dynamic Market Feed Ingestion (#146)**:
  - **Evaluasi Alert Latar Belakang**: Alert harga tetap aktif dievaluasi dan memicu notifikasi visual serta suara meskipun instrumen/koin yang bersangkutan sedang tidak dibuka pada grafik aktif.
  - **Ingesti Simbol Dinamis**: Metode `alertService.getActiveAlertSymbols()` otomatis menyuntikkan seluruh simbol alert yang aktif ke dalam putaran polling data pasar (`marketFeed.pollTick()`).
  - **Kontinuitas Polling Tanpa Idle Prematur**: Mekanisme polling pasar tetap berjalan aktif dan otomatis kembali menyala (*resume from idle*) jika terdapat alert aktif baru, menjamin kesiapan sinkronisasi trading setup dan level harga penting.

### 🔄 Diubah (Changed)
- **Attribution Bar Screenshot Adaptif Terhadap Luminansi (#144, #147)**:
  - Fungsi `resolveAttributionBarColors` pada modul snapshot komposit otomatis mengevaluasi kecerahan latar belakang bingkai grafik (`isDarkColor(frameBg)`).
  - Pada tema latar terang (*Light Theme* seperti *Red Folder News*), seluruh elemen teks identitas (nama trader, handle, bio, instrumen, timestamp, URL, dan harga pasar) menggunakan warna kontras gelap pekat dari token tema, mencegah teks putih nabrak atau pudar.
- **UI Menu Konteks Grafik Berbasis Token Semantik CSS (#147)**:
  - Refactoring `ChartContextMenu.svelte` dari warna latar abu-abu gelap statis menjadi token semantik `--bg-panel`, `--text-main`, `--bg-hover`, dan `--border-medium`, memastikan tampilan menu klik kanan kontras tinggi dan rapi di tema terang maupun gelap.

### 🐛 Diperbaiki (Fixed)
- **Perbaikan Kursor & UX Pencarian Koin (Type-to-Search Cursor Guard) (#145)**:
  - Membedakan pemicu pencarian simbol: pengetikan langsung (*keystroke type-to-search*) mengarahkan kursor ke akhir teks (`setSelectionRange(len, len)`), menyelesaikan masalah huruf pertama terhapus saat pengguna mengetik huruf kedua secara cepat.
  - Pemanggilan eksplisit (via tombol pencarian atau `Ctrl+K`) tetap memblok seluruh teks input (`select()`) agar pengguna dapat langsung menimpa pencarian sebelumnya.

## [0.31.0] - 2026-11-02

### 🚀 Ditambahkan (Added)
- **Unified Theme Engine & Full Palette Matrix (9 Dimensi) (ADR 0016)**:
  - **Matriks Palet Penuh 9 Dimensi**: Mendukung konfigurasi dan kustomisasi 6 komponen lilin individual (`bullBody`, `bullWick`, `bullBorder`, `bearBody`, `bearWick`, `bearBorder`) dan 3 atribut warna umum (`background`, `foreground/container`, `textColor`) sesuai standar modern (*chartthemes.com*).
  - **Preset Resmi Baru "Red Folder News" (`red_folder`)**: Preset tema terang (*Light Theme*) terinspirasi dari referensi jurnalisme keuangan dengan latar krem koran (`#edede9`), tipografi burgundy (`#4A0E0F`), lilin bullish rose (`#D4A5A5`), dan lilin bearish crimson (`#9B1D20`).
  - **Studio Palet Kustom Interaktif**: Sub-panel baru pada Appearance Settings dengan 9 pemilih warna individual, indikator status luminance, tombol salin cepat Hex per-item individual (`btn-mini-copy`), ekspor JSON palet, serta modal impor palet toleran yang membaca JSON maupun format teks mentah baris-demi-baris dari clipboard.
  - **Kategorisasi Eksplisit & Filter Mode Tema**: Pengelompokan tegas preset menjadi Mode Gelap (*Dark*) dan Mode Terang (*Light*) dengan badge visual `[DARK]` / `[LIGHT]` dan filter cepat (Semua, Gelap, Terang) yang tersimpan secara persisten di `AppSettings`.
  - **Adaptive Luminance Engine**: Kalkulasi deterministik berbasis kontras latar belakang untuk auto-deriving warna kisi kanvas (*grid*), garis batas (*border*), kursor silang (*crosshair*), dan separator skala chart tanpa membebani konfigurasi manual pengguna.

### 🔄 Diubah (Changed)
- **Harmonisasi Seluruh Subsistem UI Shell, Editor, & WebGL2**:
  - **Injeksi Token Vela (`--vela-*`)**: Menginjeksikan seluruh token CSS kit WebGL2 Vela dinamis ke `:root` DOM host sehingga popup gear pengaturan, menu konteks, dan dialog indikator internal Vela (`@zag-js/dialog`) tampil selaras dengan tema aktif.
  - **Reaktif Pine Editor Compartment**: Mengganti tema statis CodeMirror 6 dengan ekstensi reaktif `Compartment` yang menyelaraskan warna latar, gutter baris, selection, kursor, dan penyorotan sintaksis (*syntax highlighting*) secara adaptif antara lingkungan gelap dan terang.
  - **Sinkronisasi Dua Arah Switch Mode Tema Vela**: Menghubungkan listener `chart.onThemeSelect` ke state tema Trawangan, menyinkronkan perpindahan mode terang/gelap dari dalam dialog Vela tanpa mereset palet kustom pengguna yang sudah sesuai mode.
  - **Pemusatan Resolusi Warna Tema**: Mengabstraksikan kalkulasi warna efektif ke fungsi pembantu `resolveEffectiveThemeColors()` di `themes.ts` untuk menghilangkan duplikasi kode lintas modul.

### 🐛 Diperbaiki (Fixed)
- **Koreksi Tautologi & Penimpaan Semantik Token Brand**:
  - Menghapus logika ternary tautologis pada `document.documentElement` yang sebelumnya menimpa `--brand-primary` dengan warna lilin bearish pengguna.

## [0.30.1] - 2026-11-01

### 🐛 Diperbaiki (Fixed)
- **Sinkronisasi Event Seleksi Kanvas & Penghapusan Objek Gambar via Del/Backspace**:
  - **Penyelarasan Event Seleksi Vela**: Memperbaiki ketidaksesuaian nama event pada `chartDrawingController.ts` dari `'drawing:select'` ke event resmi WebGL2 Vela **`'drawing:selected'`** (`{ id: string | null, ids: string[] }`). Kini, mengklik objek gambar langsung pada kanvas grafik mencatat ID objek terpilih (`selectedDrawingId`) secara instan dan akurat.
  - **Fallback Cerdas Status Seleksi Engine**: Menambahkan inspeksi langsung pada array `activeChart.drawings.ctrl.selectedIds` di dalam `getSelectedDrawingId()`, menjamin ID seleksi selalu terdeteksi meski event asinkron belum sempat diproses.
  - **Dukungan Multi-Selection & Penghapusan Fleksibel**: Menambahkan method `getSelectedDrawingIds()` dan `deleteSelectedDrawing()`, serta memperbarui handler `draw-delete` di `src/routes/+page.svelte` untuk mengeksekusi penghapusan objek gambar yang sedang dipilih secara andal.
  - **Listener Dinamis Seluruh Sel Workspace**: Mengaitkan listener drawing secara dinamis ke seluruh sel yang ada di workspace serta berlangganan event `workspace.on('cell:created')` dan `workspace.on('cell:active')`.
  - **Kompatibilitas macOS Keyboard**: Menyertakan `e.code === 'Backspace'` pada matcher perintah `draw-delete` di `commandDispatcher.ts` guna menjamin tombol Backspace/Delete pada papan ketik macOS berfungsi konsisten.
  - **Pengujian Regresi Otomatis**: Menambahkan suite pengujian terfokus di `tests/reproDelDrawingSelection.test.ts` untuk memvalidasi alur klik kanvas, penekanan tombol Del/Backspace, deselect klik kanvas kosong (*safe no-op*), dan pembatalan (*undo*).

## [0.30.0] - 2026-11-01

### 🚀 Ditambahkan (Added)
- **Suite Pintasan Institusional & Produktivitas Gambar (#137, #140, #141, #142):**
  - **Smart-Toggle Object Tree & Indikator (`Alt + O`) (#140)**: Pintasan cerdas untuk membuka panel samping daftar objek dan indikator (`rightDockService.toggleTab('objects')`), berpindah ke tab objek jika sedang berada di tab lain, atau menutup panel jika sudah aktif di tab tersebut. Otomatis mengalihkan `workspaceMode` dari Pine Script ke mode terminal standar saat dibuka, dengan tetap mempertahankan fokus keyboard pada kanvas grafik.
  - **Mesin Duplikasi Objek Gambar (`Ctrl + D`) (#141)**: Mengimplementasikan method `duplicateDrawing(id)` dan `duplicateSelectedDrawing()` pada `ChartDrawingController` dengan pergeseran spasial adaptif (*gentle spatial offset*: 5 tick harga dan 60s waktu) berbasis ukuran tick harga aktual. Mendukung aksi undo/redo atomik (`DrawingUndoAction` berlabel `'create'`) serta otomatis menyeleksi klon baru.
  - **Toggle Visibilitas & Kunci Seluruh Gambar (`Alt + K` & `Alt + L`) (#137)**: Pintasan produktivitas untuk menyembunyikan/menampilkan (`bulkHideDrawings`) atau mengunci/membuka kunci (`bulkLockDrawings`) seluruh objek gambar pada grafik aktif secara serentak disertai notifikasi umpan balik (*toast feedback*).
  - **Hapus Seluruh Objek Gambar Sekaligus (`Ctrl + Delete`) (#142)**: Pintasan cepat untuk membersihkan seluruh objek gambar pada simbol aktif kanvas dengan konfirmasi dan notifikasi sistem yang aman.
  - **Pembalikan Sumbu Skala Harga (`Alt + I`) (#137)**: Pintasan untuk membalik orientasi sumbu harga vertikal (*invert price scale*) pada sel aktif melalui command dispatcher.
  - **Proteksi Pengetikan & Tampilan Cheatsheet**: Seluruh kombinasi pintasan baru dikonfigurasi dengan `allowInInput: false` guna mencegah eksekusi saat pengguna mengetik di input form, kotak pencarian, atau editor script, serta disajikan secara terstruktur di Cheatsheet Pintasan Keyboard (`F1` / `?`).
- **Tick-Aligned Price Guard (GLOSSARY.md)**:
  - Menggantikan batas toleransi harga mengambang arbitrer `0.0005` pada `isPriceMatch` di `chartDrawingController.ts` dengan ambang dinamis `getAdaptiveTickSize(expected) * 1.5`, menjamin akurasi identifikasi anchor harga di seluruh rentang harga instrumen kripto.

### 🔄 Diubah (Changed)
- **Pembaruan Deskripsi Perintah Terminal**:
  - Memperbarui deskripsi perintah `draw-delete` pada `commandDispatcher.ts` dari *"Hapus objek gambar yang sedang dipilih atau urungkan aksi"* menjadi *"Hapus objek gambar yang sedang dipilih"* agar mencerminkan semantik penghapusan objek secara tepat.

### 🐛 Diperbaiki (Fixed)
- **Delegasi Auto-Fit Scaling Viewport Grafik (`Alt + Z` & `F`) (#139)**:
  - Memperbaiki kegagalan diam-diam (*silent failure*) pada `fitChart()` yang sebelumnya memanggil method non-existent pada instans Vela. Kini mendelegasikan secara tepat ke `cell.resetView()` pada sel aktif, dengan fallback defensif berjenjang ke `renderer.resetView()`, `chart.fitContent()`, atau `chart.resetView()`.
  - Mengaktifkan kembali pintasan keyboard `Alt + Z`, tombol tunggal `F`, serta event listener `ondblclick` pada sumbu harga dan sumbu waktu untuk auto-fit framing seluruh candle historis ke viewport secara instan.
  - Memasang `chartPriceScaleInputGuard` saat sel dimount untuk mencegah objek gambar latar belakang mengklaim interaksi klik dan drag pada sumbu skala harga dan waktu.
- **Isolasi Penghapusan Objek Gambar Tunggal pada Del & Backspace (#138)**:
  - Menghubungkan perintah `draw-delete` langsung ke `chartDrawingController.deleteDrawing(selectedId)` untuk menghapus hanya objek gambar yang sedang dipilih.
  - Mencegah eksekusi `handleUndo()` yang merusak riwayat anotasi saat tidak ada objek gambar terpilih (beralih ke *safe no-op*).
  - Mengisolasi penghapusan node bertingkat pada rencana perdagangan: menghapus salah satu node (misal TP tertentu) tidak lagi menghapus seluruh rencana trading selama masih ada node aktif lain di kanvas.
- **Pencegahan Duplikasi Objek Gambar Startup & Tabrakan Teks Entry Snapshot**:
  - **Deduplikasi Gambar Pasca Startup**: Mengimplementasikan `tryRelinkPlanDrawings` untuk merekonsiliasi pemuatan database kanvas (`restoreDrawings`) dengan sinkronisasi workspace (`restorePlans`), mencegah penggandaan ganda objek gambar posisi dan kotak zona konteks (FVG) saat membuka kembali aplikasi, dilengkapi pembersihan mandiri (*self-healing*).
  - **Pencegahan Teks Entry Bertabrakan**: Memperbaiki urutan pengukuran font kanvas pada panel samping tesis mandiri (`DedicatedThesisSidePanel`), menjamin jarak horizontal aman antara label "Entry" dan angka harga entry.

## [0.29.0] - 2026-11-01

### 🚀 Ditambahkan (Added)
- **Side-by-Side Snapshot Layout & Dedicated Thesis Side Panel (#132, #133, #134, #135, #136):**
  - **Pemisahan Kanvas Bersih (Clean Chart Separation)**: Saat mengekspor tangkapan layar dalam mode *Side Panel*, kartu tesis mengambang (`FloatingThesisCard`) dilewati dari atas kanvas lilin sehingga *candlestick*, zona order block SMC, dan indikator teknikal tetap 100% terlihat tanpa terhalang elemen antarmuka, sementara lencana skala harga (Entry, SL, TP) tetap tampil utuh pada sumbu harga kanan.
  - **Panel Samping Tesis Mandiri (Dedicated 2D Thesis Side Panel)**: Menghadirkan panel analisis samping kanan terstruktur (~380px) berstandar editorial finansial modern, lengkap dengan lencana bias (*Bullish/Bearish*) dan harga entry, pil katalis multi-timeframe, blok narasi berformat epistemik (*[FAKTA]*, *[INFERENSI]*, *[SPEKULASI]*), batas invalidasi SL dengan badge risiko (`-1.00R`), daftar target likuiditas bertingkat dengan proyeksi `+R`, serta unit risiko dan catatan probabilitas setup.
  - **Adaptasi Tinggi Kanvas Dinamis & Preservasi Aspek Rasio 1:1**: Tinggi kanvas komposit snapshot beradaptasi secara dinamis mengikuti panjang teks tesis, dengan kanvas grafik lilin di sisi kiri tetap *top-aligned* mempertahankan rasio aspek 1:1 tanpa peregangan atau distorsi vertikal.
  - **Bilah Atribusi Terpadu (Unified Attribution Bar)**: *Attribution Bar* di bagian bawah membentang menyatukan grafik candlestick dan panel samping tesis di dalam satu bingkai *Branded Snapshot Frame* yang harmonis.
  - **Isolasi Watermark Keamanan**: *Security Watermark* dibatasi (*clipped*) secara ketat hanya pada area grafik di sisi kiri, menjaga keterbacaan teks dan angka pada panel tesis tetap optimal.
  - **Kontrol Interaktif pada Modal Pratinjau Snapshot (`SnapshotPreviewModal`)**: Menyediakan selektor opsi tata letak tesis saat terdapat rencana trading aktif: *Side Panel (Samping Kanan)* (bawaan & rekomendasi), *Overlay di Atas Grafik*, dan *Sembunyikan*, yang memperbarui pratinjau kanvas dan estimasi dimensi secara reaktif.
  - **Persistensi Preferensi & Integrasi Pintasan Cepat (`Ctrl+Shift+S`)**: Preferensi `snapshotThesisLayout` otomatis tersimpan ke `AppSettings` secara lokal dan diwarisi oleh pintasan salin instan ke papan klip (`Ctrl+Shift+S`), dengan *graceful fallback* ke ekspor grafik tunggal standar saat tidak ada rencana aktif atau tesis disembunyikan.
  - **Dukungan Mode Ekspor Bersih (Clean Chart Export)**: Mode *Clean Export* mendukung tata letak berdampingan tanpa margin bingkai luar dan tanpa bilah atribusi.

### 🔄 Diubah (Changed)
- **Harmonisasi Helper Kanvas & Konsolidasi Kontrak Snapshot**:
  - Mengekstrak dan menggunakan ulang fungsi helper kanvas `colorToRgba` dan `wrapCanvasText` antara `chartSnapshotOverlayService` dan `chartSnapshotService` untuk mengeliminasi duplikasi kode.
  - Mengonsolidasikan properti `tradingPlan` sebagai properti kanonikal pada antarmuka `SnapshotOptions`.

## [0.28.0] - 2026-11-01

### 🚀 Ditambahkan (Added)
- **Penguatan Parser Rencana Perdagangan Deterministik (Hardening Plan Ingestion - #131):**
  - **Deteksi Tanggal Komprehensif (`isDateOrTimestampPattern`)**: Validator mandiri untuk mencegah format tanggal kalender lengkap (ISO `YYYY-MM-DD`, `DD-MM-YYYY`), format jam/menit (`10-30 06:00`), stempel waktu dalam kurung `(10-30)`, maupun tanggal berawalan kata kunci (`OB tanggal 10-30`) keliru diekstrak sebagai zona harga konteks fiktif.
  - **Sanitasi Penekanan Markdown pada Label Institusional**: Penangkap label kini secara transparan membersihkan simbol pemformatan Markdown (`**`, `*`, `__`, `_`), sehingga zona seperti `**1H Bearish OB**` atau `*4H Bearish FVG*` diekstrak dengan nama institusional yang bersih dan presisi alih-alih label generik `Context Zone`.
  - **Proteksi Skala Harga Aset Bernilai Rendah**: Memvalidasi rentang harga terhadap harga referensi instrumen aktif sehingga rentang harga bulat riil pada koin murah ($10–$25 pada koin seharga $15) tetap dipertahankan sebagai Context Zone valid.
  - **Toleransi Sel Tabel Multiline & Karakter Pemformatan Internal**: Penggabungan sel tabel multiline yang kebal terhadap jeda baris kosong internal, penutup pipa terpisah (` |`), pembatas `---`, maupun penomoran `#1` di dalam narasi tesis.

### 🔄 Diubah (Changed)
- **Refactoring Arsitektur Parser & Pembersihan Code Smells**:
  - Mengekstrak helper lokal `ensureTrailingPipe` untuk menstandarkan format baris tabel Markdown di seluruh cabang normalisasi.
  - Mengubah variabel singkatan ambigu `lm` menjadi `labelMatch` untuk meningkatkan keterbacaan kode domain.

### 🐛 Diperbaiki (Fixed)
- **Pencatatan Lengkap Tesis/Alasan pada Tabel Multiline**: Memperbaiki anomali di mana sel narasi alasan (`reasons.entry`, `reasons.stopLoss`, `reasons.tp1`, `reasons.tp2`) bernilai kosong akibat syarat kaku `trimmed.endsWith('|')`.
- **Eliminasi False Context Zone Tanggal `10.00 - 30.00`**: Mengeliminasi kotak dan lencana zona konteks fiktif berharga ekstrem $10–$30 pada grafik aset bernilai besar (BTC) yang dipicu oleh kemunculan tanggal kalender di dekat singkatan institusional.

## [0.27.0] - 2026-11-01

### 🚀 Ditambahkan (Added)
- **Kalkulasi & Visualisasi R Dinamis pada TP1, TP2, dan SL:**
  - **Sumbu Skala Harga Kanan (Price Scale Badges)**: Menghitung rasio imbalan/risiko R-Multiple secara dinamis langsung dari selisih koordinat harga aktual anchor ($R = \frac{|\Delta\text{TP}|}{\text{riskDistance}}$).
  - **Format Label Padat**: Menyelaraskan teks badge sumbu harga kanan menjadi format padat `TP1 (+X.XXR)`, `TP2 (+X.XXR)`, dan `SL (-1.00R)`, serta `Target (+X.XXR)` dan `Stop (-1.00R)` pada alat gambar posisi manual (*single position tool*).
  - **Zero-Division Guard & Directional Sign Awareness**: Ketika level `entry == stopLoss`, kalkulasi R di-fallback secara anggun tanpa menghasilkan nilai `NaN` atau `Infinity`. Arah target yang berlawanan dengan bias setup secara akurat menampilkan tanda minus (contoh: `-0.50R`).
  - **Lencana R Stop Loss pada Kartu Tesis & Ekspor Snapshot**: Menambahkan lencana eksplisit `-1.00R` dengan aksen merah lembut berdampingan dengan harga Stop Loss pada judul seksi `INVALIDASI & STOP LOSS` di Floating Thesis Card maupun kanvas snapshot Ultra HD.
  - **Sinkronisasi Dua Arah (Bidirectional Sync)**: Menyeret anchor harga Entry, Stop Loss, atau Take Profit pada kanvas grafik secara otomatis memperbarui koordinat harga dan nilai `rMultiple` pada registry `activePlans` dan menyinkronkan seluruh kotak posisi bertingkat saudara (*sibling staged position boxes*).

### 🐛 Diperbaiki (Fixed)
- **Eliminasi String Cacat `+-` pada R-Multiple Negatif**: Memperbaiki pemformatan tanda keuntungan pada Floating Thesis Card dan snapshot overlay agar target dengan nilai R negatif tidak menghasilkan awalan ganda `+-0.50R`.
- **Pembersihan Stale R pada Stop Loss Nol**: Memastikan badge skala harga trading plan tidak lagi menampilkan nilai R usang dari metadata saat jarak risiko bernilai nol.

## [0.26.0] - 2026-10-31

### 🚀 Ditambahkan (Added)
- **Penerimaan Rencana Perdagangan Deterministik & Posisi Multi-Target (ADR-0014, #109, #110, #111, #112, #113, #115, #119, #120, #121, #122, #123):**
  - **Parser Rencana Perdagangan Lokal Cepat (Zero-LLM & Zero-OCR)**: Mesin parser deterministik berbasis regex (< 5 ms) yang mengekstrak parameter posisi (`Bias`, `Entry`, `Stop Loss`, `TP1..TPn`), rasio RRR / R-multiple, zona Fair Value Gap (FVG), serta narasi analisis kualitatif dari tabel Markdown maupun teks bebas.
  - **Sanity Guard & Tick-Aligned Price Guard**: Validasi konsistensi logika arah posisi (Bearish: SL > Entry > TP; Bullish: SL < Entry < TP) serta penyelarasan harga otomatis dengan tick size bursa aktif (`roundToTickSize`).
  - **Staged Multi-Target Position Drawing Engine**: Pemetaan target bertingkat ke dalam kontigu kotak posisi bertingkat ($t_0 \to t_1$, $t_1 \to t_2$) yang berbagi Entry & SL matematis identik, dengan label R-multiple dinamis dan transaksi Undo/Redo atomik serentak (`Ctrl+Z`).
  - **Kartu Tesis Melayang HUD (Glassmorphism Floating Thesis Card)**: HUD melayang semitransparan di atas kanvas grafik yang dapat digeser (*draggable*) dan diminimalkan (*minimizable*), menampilkan sorotan epistemik (`[FAKTA]`, `[INFERENSI]`, `[SPEKULASI]`), skenario pembatalan (*invalidation scenario*), penggambaran otomatis kotak zona FVG (*auto-draw FVG box*), serta badge harga Entry/SL/TP pada sumbu harga kanan.
  - **Penyelarasan Snapshot High-Fidelity & Isolasi Simbol Koin**: Kartu tesis kini terintegrasi secara proporsional ke dalam komposit ekspor grafik tanpa ruang kosong gelap (*void*), dan rencana perdagangan terisolasi secara ketat per simbol koin aktif (setup BTC tidak bocor saat membuka SOL).
  - **Akses Cepat & Smart Canvas Paste**: Modal import dapat dipanggil via pintasan global `Ctrl + Shift + P`, tombol Drawing Toolbar, menu konteks klik kanan, atau deteksi tempel otomatis kanvas `Ctrl + V`.
- **Komposit Tangkapan Layar Ultra HD, Profil Trader, Watermark Keamanan & Latar Kanvas Kustom (ADR-0015, #124, #125, #126, #127, #128, #129, #130):**
  - **Multi-Scale Snapshot Compositing (1x, 2x HiDPI, 4x Ultra HD, 6x Super HD)**: Dukungan ekspor resolusi ekstrim hingga 6x Super HD (~11520x6480 piksel) dengan penyesuaian skala elemen tipografi dan pratinjau dimensi piksel instan (*real-time dimension badge*).
  - **Integrasi Logo Resmi Vektor**: Mengganti monogram manual `tr` dengan logo SVG resmi `trawangan` beresolusi tinggi pada *Branded Snapshot Frame*.
  - **Pengaturan Profil Trader Mandiri (Offline-First) & Atribusi Personal**: Tab pengaturan "Profil & Watermark" baru untuk mengunggah avatar lokal (Base64), menyetel username, handle `@social`, dan deskripsi ringkas (*bio*), dengan kliping sirkular native pada Attribution Bar snapshot.
  - **Tanda Air Keamanan Anti-Maling (Anti-Theft Security Watermark)**: Teks watermark diagonal semi-transparan berputar -32° di tengah grafik kanvas untuk melindungi karya analisis dari pembajakan/reupload, dengan kontrol opasitas (5%–30%), opsi tampil di kanvas kerja langsung, serta sakelar toggle interaktif langsung di modal pratinjau snapshot.
  - **Latar Belakang Kanvas Grafik Kustom (Custom Canvas Background)**: Opsi fleksibel di tab Appearance untuk mengatur latar grafik ke mode Tema Preset Bawaan (`theme`), Warna Heksadesimal Tunggal (`solid`), atau Gradien Vertikal Dua Warna (`gradient`), yang direproduksi secara identik di kanvas live WebGL maupun ekspor 2D snapshot.
  - **Harmonisasi Desain Tema Kartu Tesis & Snapshot**: Sinkronisasi penuh token warna CSS kartu tesis melayang dan overlay snapshot dengan tema grafik aktif (#129).

### 🔄 Diubah (Changed)
- **Penyempurnaan Alur Gestur Pasca Menggambar (Draw by Holding Engine)**:
  - Mengembalikan kursor mouse ke kursor default dan mengaktifkan seleksi langsung (*auto-select*) pada objek gambar baru hasil gestur.
  - Mengisolasi penanganan pointer event kanvas tinta (*ink canvas*) dan mereset status drag grafik untuk mencegah pergeseran kanvas hantu (*ghost panning*).

### 🐛 Diperbaiki (Fixed)
- **Perbaikan Transparansi Kanvas Vela & Urutan Kompositor Watermark**:
  - Mengatasi latar belakang hitam pekat internal kontainer Vela saat mode custom background aktif.
  - Memperbaiki urutan komposit snapshot agar lilin grafik dirender terlebih dahulu sebelum tanda air keamanan, memastikan teks watermark profil melayang jelas di atas candlestick tanpa tertimpa kanvas pekat.

## [0.25.0] - 2026-10-31

### 🚀 Ditambahkan (Added)
- **Mesin Gambar Berbasis Gestur "Draw by Holding" (ADR-0013, #102, #104, #105, #106, #107):**
  - **Natural Inking via Shortcut Hold (`Shift+D` / `~`)**: Pengguna dapat menahan pintasan keyboard (`Shift+D` atau `~` / Backquote) lalu menggoreskan mouse di atas grafik secara bebas untuk langsung melahirkan alat gambar yang sesuai.
  - **Pengenalan Pola Geometris Cerdas (*Gesture Recognizer*)**:
    - *Trend Line*: Goresan garis lurus miring secara presisi menghubungkan titik awal dan akhir.
    - *Ray*: Goresan garis lurus horizontal/miring yang menembus batas sumbu harga kanan.
    - *Horizontal Line*: Goresan mendatar (< 15°) otomatis menempel (*snap*) pada wick / lilin terdekat.
    - *Vertical Line*: Goresan tegak lurus (> 75°) menancap pada waktu bar lilin.
    - *Rectangle / Box*: Goresan tertutup bersudut empat dengan deteksi rasio aspek bounding box.
    - *Ellipse*: Goresan loop oval melingkar tertutup.
    - *Fib Retracement*: Goresan tiga sisi zigzag swing-to-swing untuk memproyeksikan level Fibonacci.
    - *Arrow*: Batang garis dengan ujung kait panah terarah.
    - *Path*: Garis bersegmen dengan deteksi belokan sudut tajam.
  - **Penghapusan Coretan Cepat (*Scribble Erase*)**: Menggoreskan coretan zig-zag bolak-balik di atas objek gambar yang ada akan langsung menghapusnya seketika, dengan dukungan penuh pemulihan riwayat *Undo* (`Ctrl+Z`).
  - **Siklus Kandidat Interaktif (*Tab*) & Pembatalan (*Esc*)**: Menampilkan *floating HUD* kandidat berbatas waktu; menekan `Tab` berganti ke interpretasi alat alternatif (misal dari garis ke ray), dan `Esc` membatalkan pembuatan objek seketika.
  - **Katalog Panduan Visual (*Visual Cheatsheet Modal*)**: Modal panduan visual "Draw by holding" dengan kartu ilustrasi pola coretan untuk setiap alat yang dapat diakses langsung dari tombol toolbar samping atau pintasan.
- **Revamp Sistem Pintasan Keyboard & Input Timeframe Cepat (#102, #103):**
  - **Timeframe Quick Input Bar**: Mengetik angka (misal `1`, `5`, `15`, `60`, `240`) langsung memunculkan popover bar pencarian timeframe yang cepat dan responsif, menggantikan popup lama yang kaku.
  - **Input Dispatcher Terpusat**: Penyempurnaan isolasi penekanan tombol keyboard agar tidak bentrok dengan input form modal, Pine IDE, atau menu pencarian koin (`Ctrl+K`).
  - **Pencegahan Konflik Shortcut**: Shortcut gestur dialihkan ke `Shift+D` agar tidak memicu pencarian koin (`D`), serta pemulihan tool otomatis saat tombol shortcut dilepas.

### 🔄 Diubah (Changed)
- **Seleksi Alat & Perubahan Kursor Otomatis Pasca Gestur**:
  - Setelah goresan selesai, alat yang dikenali langsung aktif di toolbar dan kursor mouse otomatis berganti ke alat tersebut di kanvas grafik Vela.
  - Resolusi titik anchor secara otomatis mengonversi koordinat piksel goresan ke nilai waktu dan harga (*time/price*) grafik Vela melalui *drawing projector*.

## [0.24.0] - 2026-10-30

### 🚀 Ditambahkan (Added)
- **Pengaturan Lokasi Penyimpanan Snapshot Kustom (#97, #98, #99, #100, #101):**
  - **Pemilih Folder Native OS**: Tombol "Pilih Folder..." di menu Pengaturan (tab Umum) yang membuka dialog pemilih direktori native sistem operasi secara asinkron (`rfd`) di Windows, macOS, dan Linux.
  - **Konfigurasi `snapshotDirectory` di `appSettings`**: Pengguna dapat menentukan folder kustom (misal `~/Pictures/Screenshots`, `/media/storage/snaps`, atau drive sekunder) dengan persistensi SQLite lokal dan fallback otomatis ke folder `Downloads` bawaan OS.
  - **Quick Folder Chips**: Tombol cepat untuk beralih instan antara `Downloads (Bawaan)`, `Pictures/Screenshots`, dan `Desktop`.
  - **Tombol "Buka Folder" Terpadu**: Membuka langsung folder penyimpanan di File Manager native (Nautilus, Dolphin, Explorer, Finder) dari menu Pengaturan dan modal pratinjau snapshot.
- **Pipa Ekspor Biner Berkinerja Tinggi & Pengamanan Filesystem (#97, #98, #100):**
  - **Transmisi Biner Raw IPC**: Mendukung pengiriman data biner mentah (`Uint8Array` / `Vec<u8>`) dari `canvas.toBlob()` langsung ke backend Tauri, menghilangkan lonjakan serialisasi string Base64 belasan megabyte di saluran IPC.
  - **Sanitasi Path Traversal Guard**: Penegakan sanitasi ketat pada nama berkas di sisi Rust (`Path::file_name()`), memangkas dan menolak karakter traversal (`../`, `..\`, absolute root, dan titik dua `:`) demi keamanan integritas filesystem.

### 🔄 Diubah (Changed)
- **Penyelarasan Kosakata Kanonik Domain**:
  - Menyelaraskan seluruh label antarmuka dengan `GLOSSARY.md`, menggunakan istilah kanonik `Clean Chart Export` dan `Branded Snapshot Frame` pada seluruh toggle opsi ekspor.
- **Pengerasan Layanan & Integritas Umpan Balik Fallback**:
  - Menghapus tipe `any` pada `saveSnapshotToFile` menuju pengetikan TypeScript yang ketat.
  - Memastikan umpan balik unduhan fallback melaporkan folder `Downloads/[filename]` secara jujur saat terminal dijalankan di luar lingkungan desktop.
  - Mengeliminasi overhead proxy `$state` Svelte 5 pada elemen kanvas DOM di modal pratinjau.

### 🐛 Diperbaiki (Fixed)
- **Pencegahan UI Freeze & Deadlock IPC pada Linux Fedora / WebKitGTK (#97):**
  - Memperbaiki siklus reaktivitas Svelte 5 pada `$effect` modal pratinjau dengan menerapkan transisi tepi (`wasOpen`) dan pembungkus `untrack()`.
  - Mengisolasi pembaruan harga ticker WebSocket real-time (`capturedPrice`) sehingga fluktuasi harga tidak lagi memicu render komposit berulang tanpa henti.
  - Mengganti konversi sinkron berat `toDataURL` skala penuh 2x HiDPI dengan pembuatan thumbnail ringan (`createSnapshotThumbnail`) dan `URL.createObjectURL(blob)`, mengeliminasi saturasi antrean IPC dan deadlock GPU buffer di WebKitGTK.

## [0.23.0] - 2026-10-30

### 🚀 Ditambahkan (Added)
- **Offline Branded Snapshot Engine & Attribution Bar (ADR 0012, #92, #93):**
  - **Zero-Obtrusive Branded Frame**: Menggantikan watermark diagonal tradisional dengan bingkai kartu gelap minimalis berlatar belakang adaptif mengikuti tema aktif (`#0F0F0F` pada Signature Dark), sudut membulat 12px, border redup `1px rgba(255, 255, 255, 0.08)`, dan padding 24px di sekeliling grafik tanpa mengaburkan candlestick atau wick.
  - **Attribution Bar Terpadu**: Bilah metadata di bagian bawah kartu memuat logo monogram resmi `tr` hot pink (`#FF69B4`), nama brand `trawangan`, badge instrumen (`[SYMBOL] · [TF] · [BURSA]` atau `MULTI-CHART GRID · [LAYOUT] · [BURSA]`), harga penutupan terakhir terformat, stempel waktu lokal pengguna (WIB/UTC), dan tautan publik `kaleksananbarqi.github.io/trawangan`.
  - **Clean Chart Export Mode**: Opsi ekspor murni kanvas grafik WebGL2 tanpa bingkai luar atau footer untuk keperluan penyusunan laporan teknis dan embedding bersih.
  - **2x HiDPI Ultra-Sharp Rendering**: Komposit kanvas 2D dirender pada skala resolusi tajam 2x HiDPI sehingga teks dan detail garis lilin tetap jernih di layar resolusi tinggi.
  - **100% Offline & Zero Paywall**: Seluruh komposit rendering berjalan di sisi klien secara lokal tanpa lalu lintas jaringan, tanpa server cloud eksternal, dan tanpa pelacakan telemetri.
- **Header Camera Action & Pintasan Global (ADR 0012, #92, #94):**
  - **Tombol Kamera & Snapshot Menu (`SnapshotMenu.svelte`)**: Menyematkan tombol aksi `Camera` di Header kanan terminal dengan menu popover berisi 3 opsi aksi cepat: *Salin Gambar ke Clipboard*, *Simpan Gambar (PNG)*, dan *Pratinjau & Kustomisasi...*.
  - **Pintasan Keyboard Global `Ctrl+Shift+S`**: Mendaftarkan shortcut keyboard global pada `commandDispatcher` untuk menyalin tangkapan grafik ke clipboard sistem dalam waktu < 2 detik (*Clipboard-First*).
  - **Floating Snapshot Toast (`SnapshotToast.svelte`)**: Menampilkan notifikasi visual toast di sudut layar saat snapshot berhasil disalin, lengkap dengan thumbnail pratinjau, pesan resolusi 2x HiDPI, tombol aksi *"Buka Pratinjau"*, dan tombol *"Unduh File"*.
- **Modal Pratinjau Interaktif & Persistensi Pengaturan (ADR 0012, #92, #95):**
  - **Interactive Snapshot Preview Modal (`SnapshotPreviewModal.svelte`)**: Dialog modal pratinjau dengan kontrol zoom responsif (25% hingga 300%), sakelar mode *Branded Frame* vs *Clean Chart*, toggle tampilan harga dan waktu, serta tombol aksi cepat *Salin ke Clipboard* dan *Unduh PNG*.
  - **Dukungan Multi-Chart Grid Scope**: Kemampuan memilih cakupan tangkapan antara *Chart Aktif Saja* atau *Seluruh Grid Workspace* (1, 2, 2H, 4 sel) saat tata letak multi-chart aktif.
  - **Persistensi SQLite Lokal (`appSettings`)**: Preferensi snapshot pengguna (`snapshotIncludeFrame`, `snapshotIncludePrice`, `snapshotIncludeTimestamp`, `snapshotScope`) tersimpan persisten ke basis data SQLite lokal.
  - **Penamaan Berkas Terstruktur**: Format unduhan file otomatis mengikuti standar rapi `trawangan-[symbol]-[timeframe]-[timestamp].png`.

### 🔄 Diubah (Changed)
- **Ekstraksi Kanvas Terpusat**:
  - Mendelegasikan penanganan ekstraksi kanvas sel WebGL dan stitching layout multi-chart ke `ChartSessionController.getScreenshotCanvas(scope)`, menjadikan antarmuka `Chart.svelte` facade tipis yang bersih.
- **Deduplikasi Pemformatan Harga**:
  - Menyelaraskan logika format harga snapshot dengan `priceScaleLabelService.formatPriceLabel` untuk konsistensi representasi desimal bursa dan kripto.

## [0.22.0] - 2026-10-27

### 🚀 Ditambahkan (Added)
- **Hybrid Asset Logo Engine (ADR 0011, #86, #89, #90):**
  - **Offline-First Local SVG Bundle**: Menyertakan 43 aset logo vektor koin lokal di `static/icons/coins/` untuk koin-koin top (BTC, ETH, SOL, BNB, XRP, DOGE, dll.) dan mata uang kuotasi utama (USDT, USDC, IDR), menjamin render seketika tanpa jeda jaringan (<1ms).
  - **3-Tier Cascade Resolution**: Strategi resolusi bertingkat yang andal (Tier 1: SVG Lokal bawaan ➔ Tier 2: CDN Kripto Publik jsDelivr/SpotHQ ➔ Tier 3: Monogram Avatar deterministik dengan palet gradien berbasis hash ticker string).
  - **Dual-Asset Badging**: Komponen visual `<SymbolLogo />` yang menampilkan logo aset dasar (*base asset*) berdampingan dengan badge mini aset kuotasi (*quote asset*) di sudut kanan-bawah secara otomatis untuk pasangan rasio non-USDT (seperti `ETH/BTC` dan `BTC/IDR`).
  - **Integrasi Visual Luas**: Menyematkan logo koin di seluruh titik antarmuka pengguna: Header bilah atas, Bilah Koin Cepat (*Quick Symbols*), Modal Pencarian Simbol, dan Panel Daftar Pantau (*Watchlist*).
- **Adaptive Quote Parser & Arbitrary Pair Search (ADR 0011, #86, #87):**
  - **Pencarian Pasangan Fleksibel**: Mendukung pencarian pasangan koin antar-kripto dalam berbagai format query (`ETHBTC`, `ETH/BTC`, `ETH-BTC`, `ETH_BTC`) tanpa memaksakan penambahan sufiks `USDT`.
  - **Venue Capability Guard**: Mencegah pembuatan kontrak derivatif perpetual `.P` fiktif (`ETHBTCUSDT.P`) untuk pasangan kripto-ke-kripto, memastikan perutean bursa diarahkan secara tepat ke pasar Binance Spot.
  - **In-Memory Registry Spot Pair Expansion**: Memperluas registri pasangan offline dengan pasangan spot BTC terpopuler (`POPULAR_BTC_PAIRS`) untuk penelusuran kilat sub-10ms.
- **Crypto-Denominated Precision & BTC Filter Chips (ADR 0011, #86, #88):**
  - **Chip Filter Kuotasi BTC (₿)**: Menambahkan filter kuotasi `BTC (₿)` di samping USDT dan IDR pada dialog pencarian instrumen pasar.
  - **Presisi Satoshi 8 Desimal**: Memperbarui mesin format skala harga dan kartu watchlist agar menampilkan kuotasi Bitcoin dengan format satoshi hingga 8 desimal (`0.03451234 ₿`) tanpa simbol mata uang dolar (`$`).

### 🔄 Diubah (Changed)
- **Ekstraksi Ticker Bersih**:
  - Mengganti pemotongan string kaku pada resolusi logo koin dengan memanfaatkan fungsi kanonikal `parseAdaptiveSymbol`.
- **Pengaturan Gradien Monogram Avatar**:
  - Memperbarui latar belakang avatar teks koin dari warna solid menjadi gradien 135 derajat berbasis rona warna hash deterministik agar konsisten dengan estetika tema gelap Obsidian Vela.

## [0.21.0] - 2026-10-21

### 🚀 Ditambahkan (Added)
- **Jam Bursa Dunia Default di StatusBar (Tokyo, London, New York):**
  - Menampilkan jam 3 pusat keuangan utama dunia secara default: Tokyo (`TYO` / TSE - `Asia/Tokyo`), London (`LON` / LSE - `Europe/London`), dan New York (`NY` / NYSE - `America/New_York`) berformat `HH:mm` berdampingan dengan jam lokal sistem (`HH:mm:ss <TZ>`) di footer terminal.
  - **Deteksi Sesi Pasar Real-Time (*Market Session Status*)**: Indikator visual dot (Hijau = **OPEN**, Abu-abu = **CLOSED**) yang mengevaluasi jam kerja bursa secara presisi (TSE: 09:00–15:30 JST, LSE: 08:00–16:30 GMT/BST, NYSE: 09:30–16:00 EST/EDT) dengan penanganan otomatis *Daylight Saving Time* (DST) dan libur akhir pekan.
  - **1-Klik Sinkronisasi Timezone Grafik**: Mengklik salah satu pill jam bursa langsung mengubah zona waktu chart (`chartSessionController.setTimezone`) ke kota tersebut dengan aksen border pink aktif (`#ff69b4`). Mengklik jam lokal mereset timezone chart ke zona lokal pengguna.
  - **Adaptasi Responsif Layar Sempit (< 1079px)**: Deretan jam dunia otomatis menciut menjadi tombol popover interaktif `World Clocks` saat ruang bilah status terbatas agar tidak mendesak tombol utilitas telemetri dan terminal logs.
  - **Kustomisasi Seleksi Bursa di Modal Settings**: Menambahkan toggle global `showWorldClocks` serta pemilih bursa mandiri (*chip-toggle*) di **Settings > Preferensi Regional** untuk fleksibilitas pengaturan kota yang ingin ditampilkan.

### 🔄 Diubah (Changed)
- **Normalisasi Format Jam Lokal:**
  - Format waktu lokal kini selalu menggunakan separator titik dua standar (`HH:mm:ss`) serta mendeteksi singkatan zona waktu sistem secara dinamis (`WIB`, `WITA`, `WIT`, `JST`, `BST`, dll.) menggunakan API `Intl.DateTimeFormat`.
- **Standarisasi Terminologi Pengaturan:**
  - Mengubah label status nonaktif toggle jam dunia dari *"Senyap"* menjadi *"Nonaktif"* agar selaras dengan toggle preferensi lainnya.

## [0.20.0] - 2026-10-21

### 🚀 Ditambahkan (Added)
- **Arsitektur Dual-Layer Snapping ("Sticky") (ADR 0010, #81, #82):**
  - **Tick-Aligned Price Guard**: Mesin pembulatan harga adaptif bertingkat yang selalu mematuhi ukuran *tick* bursa atau presisi nominal harga aset (mencegah desimal liar tak berhingga seperti `$68421.391827419`).
  - **OHLC Magnet Snapping**: Mengunci koordinat harga secara otomatis ke titik Open, High, Low, atau Close lilin candlestick terdekat dengan radius toleransi 15 piksel, memprioritaskan titik ekstrem sumbu lilin (High/Low) di atas Open/Close.
  - **Shift Inversion Guard**: Menahan tombol `Shift` saat melakukan *drag* garis batas atau menggambar akan membalik status snapping secara sementara untuk fleksibilitas instan tanpa bolak-balik menyalakan kontrol toolbar.
  - **Snap Halo Indicator**: Umpan balik visual berupa titik pendar (*halo dot*) beranimasi denyut (*pulse*) tepat pada koordinat X dan Y lilin yang sedang dikunci, disertai tag `MAGNET: HIGH/LOW` pada badge harga.
- **Revamp Manajemen Alert Dua Arah (ADR 0010, #81, #83, #84):**
  - **Unified Create & Edit Modal (`CreateAlertModal.svelte`)**: Merefaktor dialog alert untuk mendukung mode pembuatan maupun penyuntingan penuh dengan data lama terisi otomatis, tombol "Simpan Perubahan" yang memanggil `alertService.updateAlert`, serta tombol aksi cepat "Hapus Alert Ini".
  - **Akses Sunting Langsung di Kanvas (`Chart.svelte`)**: Menambahkan tombol pensil (*Edit*) dan dukungan *double-click* langsung pada *badge* garis alert kanvas grafik untuk membuka modal sunting seketika.
  - **Tombol Sunting di Panel Samping (`WatchlistPanel.svelte`)**: Menyematkan tombol aksi edit berikon pensil (`Pencil`) pada setiap item baris daftar alert.
- **Integrasi Presisi pada Long/Short Position Tool (#85):**
  - Ketiga jangkar pengukuran harga pada *Risk/Reward Position Tool* (Entry, Stop Loss, dan Take Profit) kini otomatis disanitasi menggunakan *Tick-Aligned Price Guard* dan mematuhi penambatan magnet lilin OHLC, memastikan rasio risiko/imbalan dihitung dari level harga yang bersih.

### 🔄 Diubah (Changed)
- **Sanitasi Otomatis pada `alertService`:**
  - Metode `addAlert` dan `updateAlert` pada `alertService` kini secara otomatis melakukan kuantisasi harga target ke kelipatan *tick size* terdekat sebelum disimpan ke penyimpanan lokal dan disiarkan ke subscriber.

## [0.19.0] - 2026-10-19

### 🚀 Ditambahkan (Added)
- **Arsitektur Dual-Track Volume & Native WebGL2 Overlay (ADR 0009, #76):**
  - Menerapkan arsitektur volume jalur ganda (*Dual-Track Volume Architecture*): layer histogram volume bawaan engine WebGL2 Vela (`nativeType: 'volume'`) aktif secara default di bagian bawah kanvas harga utama untuk setiap sel grafik baru. Memberikan render 60 FPS bebas *latency* tanpa membebani Web Worker Pine Script.
  - Menyediakan skrip resmi Pine Script v5 untuk Volume di katalog indikator, dilengkapi garis Moving Average (SMA 20) dan pewarnaan lilin *up/down* bagi pengguna yang membutuhkan kustomisasi formula atau sinyal *alert*.
  - Menambahkan kontrol visibilitas volume (`showVolume`) terintegrasi pada **Settings Modal -> General/Chart** dan langsung di bilah dock **Unified Object Tree** (ikon mata).
- **Session VWAP dengan Dual Standard Deviation Bands (ADR 0009, #76):**
  - Menyediakan preset resmi **Session VWAP** Pine Script v5 (mengadopsi basis formula resmi TradingView v6) dengan atribut `overlay=true`.
  - Kalkulasi kumulatif `ta.vwap` dengan *session reset* harian berbasis zona waktu bursa (*exchange timezone*).
  - Dilengkapi pita deviasi standar ganda (±1σ dan ±2σ) serta arsiran transparan (*translucent fills*), dengan parameter pengganda deviasi dan visibilitas band yang dapat dikonfigurasi melalui dialog *Inputs*.
- **Kategori Khusus 'Volume' pada Pustaka Indikator (ADR 0009):**
  - Menambahkan kategori resmi baru **`Volume`** pada modal katalog indikator (`IndicatorModal.svelte`), mengelompokkan preset Volume dan Session VWAP agar mudah ditemukan.
- **Sinkronisasi Multi-Chart & Persistensi Workspace:**
  - Status visibilitas volume disimpan persisten di dalam skema `SavedWorkspace` dan snapshot sesi `ChartSessionController`.
  - Sinkronisasi perubahan visibilitas volume otomatis menyebar ke seluruh sel grafik saat multi-chart sync aktif.
- **Lisensi Proyek:**
  - Menambahkan berkas lisensi resmi open-source MIT License ke repositori.

### 🔄 Diubah (Changed)
- **Sinkronisasi Warna Volume Otomatis Mengikuti Tema Aktif:**
  - Menyelaraskan palet warna volume (baik Native WebGL2 histogram maupun Pine Script Volume study) secara otomatis dan *real-time* saat berganti tema terminal (Dark, Light, Retro Terminal, dll.), memastikan kontras lilin *bullish* dan *bearish* tetap optimal tanpa perlu reload halaman.

### 🐛 Diperbaiki (Fixed)
- Memperbaiki evaluasi eksekusi formula VWAP Pine Script dan penanganan sinkronisasi multi-chart layout.

## [0.18.1] - 2026-10-19

### 🐛 Diperbaiki (Fixed)
- **Sinkronisasi Multi-Watchlist Registry & Modal Pencarian Simbol:**
  - Memperbaiki `handleToggleWatchlistSymbolFromSearch` di root page agar memutasi `watchlistRegistry.updateActiveItems` dan `insertSymbolIntoSection`, memastikan koin yang disimpan dari dialog `SymbolSearchModal` (`Ctrl+K` / Header / *Cari Pair*) langsung tercatat ke registry dan counter pada dropdown switcher seketika bertambah.
  - Menghubungkan root page secara reaktif ke `watchlistRegistry.subscribe()` sehingga instrumen pada watchlist aktif non-default (seperti watchlist kustom "futures") selalu sinkron saat beralih daftar pantau.
- **Klarifikasi Label Menu Klik Kanan Koin:**
  - Mengubah label menu context klik kanan pada baris koin dari *"Daftar Utama (Tanpa Kategori)"* menjadi *"Tanpa Kategori (Bagian Atas)"* untuk mengeliminasi kebingungan pengguna saat berada di watchlist selain "Daftar Utama".
- **Normalisasi Format Bursa & Pencarian Omni-Search:**
  - Memperbaiki `handleAddSymbolFromExchange` dan pengecekan `isInWatchlist` pada template omni-search agar menggunakan `formatWatchlistEntry` dan `parseWatchlistEntry` yang konsisten dengan provider.
  - Memperbolehkan sinkronisasi daftar simbol lokal ketika bernilai array kosong (`[]`) untuk watchlist baru yang belum memiliki instrumen.
  - Menambahkan guard idempotensi `if (this.isLoaded)` pada `WatchlistRegistryService.load()` untuk mencegah *race condition* reload.
- **Proteksi Navigasi Shortcut Keyboard:**
  - Menyaring token divider kategori (`#section:`) pada navigasi instrumen keyboard (`Space` / `Shift+Space`), memastikan chart hanya berpindah ke pair perdagangan valid.

## [0.18.0] - 2026-10-19

### 🚀 Ditambahkan (Added)
- **Multi-Watchlist Registry & Switcher Popover (ADR-0008, #70, #71, #72):**
  - Menggantikan bilah preset statis lama dengan bilah dropdown selektor popover di bagian atas panel Watchlist (`WatchlistSwitcher.svelte`).
  - Mendukung pembuatan daftar pantau tak terbatas dengan nama kustom, duplikasi cepat, ganti nama, dan penghapusan dengan modal konfirmasi aman.
  - Menyediakan preset sistem pabrik (`Binance Top 10` dan `Indodax IDR`) yang bebas dimodifikasi dengan tombol penyelamat *"Reset ke Bawaan"*.
  - Proteksi terminal: daftar pantau terakhir dan "Daftar Utama" tidak dapat dihapus, dengan auto-fallback otomatis saat penghapusan watchlist aktif.
  - Migrasi transparan tanpa kehilangan koin dari format penyimpanan warisan (*legacy storage*) ke slot `user_multi_watchlists`.
- **Watchlist Section Dividers & Grouping (ADR-0008, #70, #73, #74):**
  - Format data linier *Flat Ordered List* berbasis token `#section:<id>:<name>:<isCollapsed>`, memastikan operasi pembacaan dan reordering berkecepatan $O(1)$.
  - Baris pembatas kategori (*Section Dividers*) visual dengan status *collapse/expand* yang tersimpan persisten di penyimpanan lokal.
  - Menu aksi kategori titik tiga (`···`) untuk *"Ganti Nama Kategori"* dan *"Hapus Kategori (Simpan Koin)"* (menghapus kategori tidak menghapus instrumen di dalamnya).
  - Tombol toolbar [`FolderPlus`] untuk penambahan kategori baru secara instan.
- **Symbol Placement Cerdas, Drag & Drop, dan Menu Aksi Koin (#70, #75):**
  - **Penempatan Simbol Otomatis:** Koin baru yang ditambahkan via input cepat `+`, Omni-Search, maupun menu `Ctrl+K` otomatis disisipkan ke bawah kategori terbuka terakhir (atau di paling atas daftar jika tanpa kategori).
  - **Drag & Drop Reordering:** Menyeret (*drag and drop*) koin maupun baris pembatas kategori melintasi seksi dengan indikator garis pemandu aksen (*accent drop target line*).
  - **Menu Aksi & Klik Kanan Koin:** Tombol opsi hover `···` dan klik kanan (`oncontextmenu`) pada baris instrumen untuk *"Pindahkan ke Kategori..."* dengan submenu pilihan kategori.
- **Multiplexer Safe Polling Filter:**
  - Token seksi disaring di tingkat `subscribeWatchlistTickers` dan `pollTick` sehingga adapter bursa tidak pernah menerima string non-ticker.
  - Instrumen di bawah kategori terlipat (*collapsed*) tetap dipolling secara aktif di latar belakang sehingga Price Alert dan data harga seketika segar saat kategori dibuka kembali.

### 🔄 Diubah (Changed)
- Mengisolasi perubahan multi-watchlist murni di dalam tab Watchlist, menjaga bilah *Quick Symbols* di Header tetap bersih dan ringkas.
- Sinkronisasi instrumen watchlist aktif ke penyimpanan legacy secara otomatis menyaring token kategori agar tidak mencemari pembacaan data eksternal.

### 🐛 Diperbaiki (Fixed)
- Memperbaiki kompilasi Linux pada `tauri-plugin-deep-link` dengan mengunci dependensi `rust-ini` ke versi `0.21.1`.

## [0.17.0] - 2026-10-19

### 🚀 Ditambahkan (Added)
- **Unified Object Tree & Layer Inspector (ADR 0007):**
  - Menyatukan layer Indikator Aktif dan Objek Gambar Teknikal ke dalam dua grup hierarki *collapsible* pada dock panel kanan.
  - Kontrol granular per item: toggle visibilitas, gembok (lock/unlock), hapus individual, konfigurasi parameter (gear), dan tombol pembuka source code langsung di Pine IDE.
  - Aksi massal: sembunyikan semua gambar, kunci semua gambar, dan hapus semua gambar secara serentak dengan modal konfirmasi.
  - Sinkronisasi dua arah (*Two-Way Selection Sync*): klik item di layer menyorot objek di kanvas; klik objek gambar di kanvas menyorot dan menggulir otomatis (*smooth scroll into view*) item di panel layer, serta membuka grup yang tertutup secara reaktif.
- **Chart Deep Link Bridge & Browser Interception (ADR 0007):**
  - Mendaftarkan skema protokol native OS `trawangan://` dengan Single-Instance Guard (`tauri-plugin-single-instance` & `tauri-plugin-deep-link`) agar tautan dari browser eksternal langsung memfokuskan jendela Trawangan aktif tanpa membuat proses baru.
  - Normalisasi simbol otomatis: membersihkan sufiks kontrak derivatif (`.P`, `-PERP`, `SWAP`) dan parsing base/quote currency.
  - **Multi-Provider Fallback Routing:** Memprioritaskan feed bursa asal (misal Binance), dan secara otomatis mengalihkan feed ke bursa cadangan terbaik (`bitunix`, `indodax`, `bybit`) jika pair tidak tersedia di bursa asal, disertai notifikasi visual transparan.
- **Companion Userscript Tampermonkey v1.1.0 & Interactive Floating HUD:**
  - Skrip browser pendamping (`scripts/trawangan-browser-bridge.user.js`) dengan metode peluncuran anchor click dan Floating Action Banner interaktif di halaman TradingView untuk memintas pemblokiran pop-up browser.
  - Sinkronisasi otomatis ke clipboard untuk memicu Smart Clipboard Watcher di latar belakang.
- **Smart Clipboard Link Sentry:**
  - Pemantau papan klip lokal pasif dengan deduplikasi hash saat jendela Trawangan difokuskan, memunculkan toast konfirmasi non-intrusif ("Buka di Trawangan" / "Abaikan") di pojok kanan bawah terminal.
- **Panduan & Skrip Browser Terintegrasi di Pengaturan:**
  - Seksi panduan dan tombol 1-klik salin skrip Tampermonkey terpasang di tab **Bantuan & Shortcut (F1)** dan **Sistem & Skrip Browser**.

### 🔄 Diubah (Changed)
- **Peningkatan Tipografi & Keamanan Tipe (Type Safety):**
  - Menambahkan metode formal `getSearchEngine(): SymbolSearchEngine` pada antarmuka `IMarketFeedService` dan `MarketFeedService`, mengeliminasi unsafe type assertion `(marketFeed as any)`.
  - Mengganti repeated switches pemetaan bursa dengan kamus pemetaan konstan `EXCHANGE_MAP`.

### 🧪 Pengujian (Tests)
- Menambahkan 25 unit test baru pada `tests/urlInterceptorService.test.ts`, `tests/clipboardWatcherService.test.ts`, dan `tests/chartDrawingLayerOperations.test.ts` (total 237 tests passing di 36 suites, 100% lulus).

## [0.16.0] - 2026-10-18

### 🚀 Ditambahkan (Added)
- **Isolasi Objek Gambar Analitis per Bursa (Exchange-Aware Drawing Isolation) (#64, #65):**
  - Menerapkan arsitektur compound storage key `${providerId}:${symbol}` pada kanvas grafik dan SQLite lokal, memisahkan coretan teknikal antar bursa secara absolut (misal BTCUSDT di Binance terpisah dari BTCUSDT di Bitunix).
  - Mengimplementasikan pembersihan kanvas eksplisit via `clearCanvasVisuals()` saat berpindah konteks dan fallback kompatibilitas mundur ke data legacy `binance`.
- **Navigasi Bursa Deterministik pada Pencarian Simbol (#64, #66):**
  - Memastikan pemilihan simbol dari modal pencarian (Ctrl+K) langsung beralih ke bursa target sesuai `providerHint`, mengeliminasi network error palsu.
- **Watchlist Polling Multiplexer Multi-Bursa (#64, #67):**
  - Mempartisi simbol daftar pantau dan mengeksekusi polling harga latar belakang secara paralel ke masing-masing adapter bursa (`binance`, `bitunix`, `indodax`) tanpa membebani provider aktif.
- **Model Data Watchlist Multi-Provider & Badge Visual Venue (#64, #68):**
  - Mendukung format entri watchlist `${providerId}:${symbol}` dengan backward compatibility parsing.
  - Menghadirkan badge visual venue (`.venue-badge`) pada Omni-Search dan Watchlist panel, serta auto-routing bursa 1-klik saat simbol dipilih.
- **Drawing Synchronization Boundary Guard Multi-Chart (#64, #69):**
  - Membatasi propagasi gambar analitis hanya antar sel grafik yang berbagi `providerId` dan `symbol` yang identik, mencegah distorsi skala harga lintas bursa pada layout multi-pane.
- **Native Rust IPC HTTP Bridge Bebas CORS:**
  - Menyediakan perintah native Tauri IPC `http_get` via `reqwest` di backend Rust dan bridge `universalFetch` di frontend. Menghilangkan 100% pemblokiran CORS WebView2 Chromium saat memuat feed pasar, candle Vela, dan ping telemetri untuk Bitunix dan Indodax.

### 🐛 Diperbaiki (Fixed)
- **Eliminasi Hilangnya Gambar saat Switch Simbol Cepat (Event Suppression Guard & Debounce Flush):**
  - Mencegah penimpaan dokumen kosong ke database SQLite akibat cascading event `drawing:removed` saat pembersihan kanvas dengan guard `isRestoring`.
  - Mengimplementasikan `flushDrawings()` untuk mengamankan perubahan gambar in-flight yang terjadi dalam interval debounce 400ms sebelum konteks simbol berpindah.
- **Perbaikan Status Palsu `FEED STALLED` & `FEED BLOCKED`:**
  - Menghilangkan kegagalan HTTP akibat pembatasan CORS pada Bitunix dan Indodax di desktop app.
  - Memperbaiki cacat endpoint single ticker Bitunix dari 404 menjadi batch lookup `/tickers`.

### 🧪 Pengujian (Tests)
- Menambahkan test suite baru: `tests/exchangeAwareDrawing.test.ts`, `tests/deterministicProviderSwitching.test.ts`, `tests/multiProviderPolling.test.ts`, `tests/exchangeAwareWatchlist.test.ts`, `tests/multiChartSync.test.ts`, `tests/drawingContextPreservation.test.ts`, dan `tests/universalHttpClient.test.ts` (total 212 tests passing).

## [0.15.0] - 2026-10-14

### 🚀 Ditambahkan (Added)
- **Harmonisasi Warna Candlestick dengan Theme Preset WebGL2 (#59, #60):**
  - Mengintegrasikan pembaruan `applyConfig({ candles, bars })` pada `ChartSessionController.setTheme()` sehingga seluruh Theme Preset (Signature, Binance Classic, Bitunix Neon, TradingView, Coinglass) langsung memperbarui warna badan, sumbu (*wick*), dan garis tepi (*border*) candlestick di seluruh sel grafik WebGL2 tanpa memerlukan reload atau membuka dialog setelan internal Vela.
  - Mempertahankan Signature Theme cyberpunk minimalis dengan lilin bullish putih gading (`#F7F7F7`) dan bearish hot pink (`#FF69B4`).
- **Kustomisasi Lilin Hibrida (Bull & Bear) di Tab Tampilan (#59, #61):**
  - Menghadirkan kontrol pemilih warna mandiri (*color pickers*) untuk lilin Bullish dan Bearish di `AppearanceTab.svelte`.
  - Menerapkan kalkulasi deterministik penurunan kecerahan garis tepi (*border*) otomatis sebesar 15% via utilitas baru `deriveBorderColor()` di `colorUtils.ts` agar tepi lilin tetap tegas dan nyaman di mata tanpa konfigurasi rumit.
  - Menyediakan tombol *"Reset ke Tema"* untuk mengembalikan warna lilin ke setelan bawaan tema aktif dengan sekali klik.
  - Mendukung pengetikan langsung kode warna hex dengan auto-prefix simbol tanda pagar `#`.
  - Persistensi pengaturan warna kustom di `appSettings` tersimpan otomatis lintas sesi aplikasi.
- **Penyelarasan Transisi Tema & Reset Setelan Pabrik Cerdas (#59, #62):**
  - Memilih Theme Preset baru di grid kartu tema secara otomatis membersihkan warna kustom (*auto-clear*) agar pengguna langsung merasakan visual otentik dari tema baru yang dipilih.
  - Menyelaraskan tombol *"Reset ke Setelan Pabrik"* pada setelan grafik agar memulihkan lilin dan elemen grafik ke Theme Preset yang sedang aktif, bukan warna pabrik lawas.

### 🧪 Pengujian (Tests)
- Menambahkan rangkaian unit test menyeluruh pada `tests/chartThemeCandleSync.test.ts` (propagasi tema, override warna kustom, reset setelan pabrik) dan `tests/colorUtils.test.ts` (akurasi formula derivasi warna heksadesimal).

## [0.14.1] - 2026-10-14

### 🐛 Diperbaiki (Fixed)
- **Reaktivitas Timeframe, Layout Grid, dan Simbol Grafik (#55, #56, #57):**
  - **Propagasi Timeframe ke Vela Workspace (#56):** Memperbaiki metode `ChartSessionController.setTimeframe()` agar secara eksplisit meneruskan mutasi interval/timeframe ke seluruh sel workspace aktif via `cell.setTimeframe()`.
  - **Sinkronisasi Simbol & Timeframe (#56):** Menyelaraskan alur `setSymbol(symbol, timeframe)` pada controller sehingga pembaruan timeframe tidak hanya disimpan di memori internal, melainkan diteruskan ke sel grafik.
  - **Eliminasi Svelte 5 Effect Dependency Starvation (#57):** Memperbaiki penanganan `$state` pada `isMounted` di `Chart.svelte` dan mengekstrak evaluasi seluruh props (`symbol`, `timeframe`, `layout`, `syncConfig`, dll.) secara eksplisit di baris teratas blok `$effect`. Ini mencegah hilangnya pelacakan dependensi reaktif Svelte 5 yang sebelumnya menyebabkan pergantian timeframe, simbol, dan layout tidak bereaksi.
  - **Sinkronisasi Fokus Multi-Chart Cell (`cell:active`) (#56, #58):** Memasang listener event `cell:active` pada Vela Workspace di controller untuk memicu callback `onActiveCellChange({ symbol, timeframe })`, sehingga status simbol dan interval di top bar selalu tersinkronisasi saat pengguna mengeklik sel berbeda pada grid multi-chart.
- **Rangkaian Tes Regresi Reaktivitas Grafik (#58):**
  - Menambahkan pengujian end-to-end headless pada `tests/chartReactivityRepro.test.ts` dan `tests/chartSessionController.test.ts` untuk memvalidasi interaksi pergantian timeframe, transisi layout multi-chart, dan propagasi fokus sel.

## [0.14.0] - 2026-10-14

### 🚀 Ditambahkan (Added)
- **Deep ChartSessionController & Headless Lifecycle Seam (#49, #51):**
  - Mengimplementasikan `ChartSessionController` sebagai deep module independen yang mengabstraksi orkestrasi sesi grafik, siklus hidup WebGL2 Vela Workspace, inisialisasi multi-bursa (Binance, Indodax, Bitunix, Hyperliquid, Coinbase), dan pembersihan memori.
  - Mendukung injection `workspaceFactory` untuk eksekusi headless unit testing tanpa memerlukan DOM atau kanvas WebGL nyata.
- **Multi-Chart Grid Synchronization & Deep Workspace Persistence (#49, #53):**
  - Mengenkapsulasi alur perpindahan layout grid multi-chart (1, 2, 2h, 4 sel) beserta sinkronisasi kursor, viewport, simbol, dan indikator.
  - Menghadirkan rekonsiliasi atomik `saveWorkspaceState` dan `loadWorkspaceState` yang memulihkan proporsi sub-pane (`paneWeights`), konfigurasi skala harga logaritmik/manual (`priceScaleState`), style harga, bar spacing, serta indikator aktif ke seluruh sel.
  - Menyediakan persistensi pengaturan grafik pengguna (`saveCurrentSettingsAsDefault` dan `resetSettingsToFactory`).

### 🔄 Diubah (Changed)
- **Perampingan Monolit `Chart.svelte` (< 350 Baris) (#49, #54):**
  - Memangkas komponen inti `Chart.svelte` dari 2.940 baris menjadi hanya 347 baris presentasi deklaratif yang ramping dan mudah dipelihara.
  - Mengekstrak 440 baris stylesheet presentasi ke berkas terpisah `src/lib/components/chart.css`.
  - Mengeliminasi seluruh loop iterasi sel imperatif, mutasi DOM manual, dan redundansi observer dari lapisan view komponen.
- **Pembersihan Modul Dead Storage Facades (#49, #50):**
  - Mengeliminasi modul lama `drawingStorage.ts`, `workspaceStorage.ts`, dan `marketProvider.ts` yang redundan, serta memigrasikan seluruh pemanggil ke antarmuka resmi `persistence.ts` dan `marketFeed`.

### 🐛 Diperbaiki (Fixed)
- **Penyatuan Siklus Hidup Indikator & Defensive Price Line Guard (#49, #52):**
  - Mengintegrasikan manajemen indikator dan pencegahan residu zombie ke dalam controller tunggal, memastikan sinkronisasi penghapusan instans di semua sel grid.
  - Menyatukan interseptor defensif `enforceCurrentPriceLine` agar garis harga terkini tidak pernah hilang saat switching simbol, pergantian timeframe, atau mutasi layout multi-chart.

## [0.13.1] - 2026-10-14

### 🐛 Diperbaiki (Fixed)
- **Eliminasi Residu Zombie Indikator pada Siklus Save-Load Workspace (#48):**
  - Memperbaiki penanganan event `indicator:removed` dari engine Vela yang sebelumnya mengabaikan ID indikator yang dihapus.
  - Mengimplementasikan modul `IndicatorRegistry` dengan fitur auto-pruning indikator mati dan pencocokan ID multi-cell yang menyeluruh.
  - Memastikan `getActiveIndicators()` tidak lagi mengembalikan fallback handle zombie ke fungsi simpan workspace, sehingga indikator yang dihapus dari kanvas atau daftar objek tidak akan muncul kembali saat me-load workspace.

## [0.13.0] - 2026-10-13

### 🚀 Ditambahkan (Added)
- **Hand-Pull Pan Navigation Mode (#43, #45):**
  - Mode geser kanvas tangan (Hand-Pull) di bilah alat kiri untuk navigasi grafik yang mulus dan bebas distraksi.
  - Saat aktif, kursor kanvas berubah menjadi `grab` / `grabbing`, dan seluruh interaksi geser murni menggeser kanvas tanpa risiko memindahkan titik atau garis gambar teknikal.
  - Didukung tombol pintas <kbd>H</kbd> untuk beralih mode secara instan, serta penahanan tombol <kbd>Spacebar</kbd> untuk geser kanvas sementara.
- **Flyout Pointer & Navigation Selector (#43, #45):**
  - Slot teratas bilah alat gambar kiri diubah menjadi flyout selektor terpadu untuk Kursor (`MousePointer`), Hand-Pull (`Hand`), dan Penghapus (`Eraser`).
- **Interactive Single-Item Eraser Mode (#43, #46):**
  - Mode penghapus interaktif satuan yang terintegrasi langsung dengan engine Vela. Pengguna dapat menghapus objek gambar teknikal apa pun dengan 1-klik di kanvas tanpa menu konteks.
  - Menekan tombol <kbd>Esc</kbd> otomatis mengembalikan kontrol ke mode kursor standar.
- **Zero-Omission 76 Vela Drawing Tools Suite (#43, #47):**
  - Ketersediaan 100% dari seluruh 76 varian `DrawingTypeKey` engine Vela di toolbar Trawangan tanpa pengurangan.
  - Setiap varian alat gambar dilengkapi label dwibahasa, kata kunci pencarian berindeks, dan ikon visual Lucide yang spesifik tanpa *fallback* generik.
- **Quick Stamp Palette (#43, #47):**
  - Palette stempel visual cepat untuk alat `iconstamp` dan `flagmark`, menyediakan preset siap pakai: Target 🎯, Warning ⚠️, Breakout 🚀, Pin 📌, dan Flag 🚩.

### 🐛 Diperbaiki (Fixed)
- **Defensive Current Price Line Enforce Engine (#43, #44):**
  - Memasang interceptor defensif pada mutasi konfigurasi grafik Vela (`applyConfig`) agar mutasi parsial (perubahan tema, margin, toggle skala logaritmik) tidak pernah menimpa `priceScale.currentPriceLine` menjadi `undefined`.
  - Mengimplementasikan auto-healing pada siklus event `market:changed` dan `history:complete` dengan memicu `native.scheduler.invalidate(4)` untuk memastikan garis harga terkini selalu tampil konsisten tanpa berkedip atau hilang senyap.

## [0.12.1] - 2026-10-13

### 🐛 Diperbaiki (Fixed)
- **Eliminasi Svelte Runtime Error Duplicate Key pada Pencarian Simbol (#26):**
  - Mengatasi crash `https://svelte.dev/e/each_key_duplicate` saat membuka modal pencarian via `Ctrl+K`, Type-to-Search, atau tombol pencarian header.
  - Memperkenalkan helper `getSearchResultKey` untuk membentuk kunci unik majemuk (`provider:symbol:type`) sehingga item dari bursa yang berbeda (seperti `BTCUSDT.P` di Binance Futures dan Bitunix Futures) tidak lagi berbenturan pada blok `{#each}` Svelte.
  - Mencegah UI membeku (*freeze/stuck*) saat rekonsiliasi DOM komponen pencarian simbol.

### 🛡️ Pertahanan Berlapis (Defense-in-Depth)
- **Deduplikasi Final pada SymbolSearchEngine:**
  - Menambahkan filter deduplikasi akhir berbasis `getSearchResultKey` pada metode `search()` dan `searchLocal()` untuk menjamin integritas data 100% unik sebelum diteruskan ke antarmuka pengguna.
- **Penyelarasan Key pada Watchlist Omni-Search:**
  - Menyelaraskan blok perulangan hasil pencarian bursa di `WatchlistPanel` menggunakan `getSearchResultKey` yang konsisten.
- **Reset State Dialog Pencarian:**
  - Memastikan `query` dan `selectedIndex` ter-reset secara bersih ke `initialQuery || ''` dan `0` saat dialog dibuka.

## [0.12.0] - 2026-10-13

### 🚀 Ditambahkan (Added)
- **Ergonomi Kanvas & Intersepsi Keyboard Cepat (Type-to-Search Canvas Guard) (#26, #27):**
  - Intersepsi keystroke alfanumerik cerdas saat fokus pada kanvas grafik yang otomatis membuka modal pencarian simbol tanpa memicu gangguan manipulasi grafik atau konflik hotkey.
  - Akses pencarian simbol global instan melalui pintasan keyboard `Ctrl+K` / `Cmd+K` dengan auto-focus query input.
- **Pencarian Simbol Sub-5ms & Auto-Switching Provider Multi-Bursa (#26, #28):**
  - Respons pencarian simbol super cepat (< 5ms) memanfaatkan indeks cache memori lokal.
  - Pengalihan otomatis (*auto-switching*) penyedia data (Binance, Indodax, Bitunix) saat simbol dipilih dari hasil pencarian tanpa perlu konfigurasi manual.
- **Sinkronisasi Zona Waktu Reaktif Antar-Pane Vela Workspace (#26, #29):**
  - Sinkronisasi pengaturan zona waktu (WIB/Asia/Jakarta, UTC, Asia/Bangkok, New York, Tokyo, London, Sydney) secara reaktif ke seluruh sel multi-pane workspace grafik Vela dan native renderer.
- **Adaptive UI Typography Scale (#26, #30):**
  - Opsi skala ukuran tipografi antarmuka terpadu (Kompak 12px, Default 13px, Nyaman 14px, Luas 16px) yang secara adaptif menyesuaikan seluruh panel dock rail, bilah status, header, dan teks label kanvas.

### ⚡ Performa & Optimasi (Performance)
- **Promise Caching Dynamic Import pada `TauriSqliteAdapter` (#31):**
  - Meng-cache promise dynamic import dari `@tauri-apps/api/core` untuk menghindari overhead re-import berulang pada setiap pemanggilan database persistence layer.
- **Pre-allocation Array Candle Bitunix (#35):**
  - Mengoptimalkan alokasi memori heap dengan menginisialisasi ukuran array lilin di awal (`new Array(len)`) saat parsing respons pasar Bitunix.
- **Optimasi Pengambilan Watchlist di Rust Backend (#37):**
  - Menggantikan iterasi manual dengan idiomatic `.collect()` pada layer Rust Tauri untuk mempercepat serialisasi data watchlist.

### 🛡️ Keamanan & Perbaikan Bug (Fixed & Security)
- **Remediasi Celah DOM-based XSS pada `app.html` (#32):**
  - Mengganti injeksi `innerHTML` langsung pada variabel title dengan metode DOM aman (`createElement`, `textContent`) guna mengeliminasi potensi celah cross-site scripting.
- **Binding Timezone ke Konstruktor Vela & Renderer Native (#29):**
  - Menghubungkan opsi zona waktu langsung ke konstruktor `VelaWorkspace` serta pemanggilan `workspace.setTimezone(tz)` dan `native.set('timezone', tz)` agar sumbu waktu grafik selalu akurat.
- **Pembersihan Scanner Komentar Bug pada Test Suite (#40):**
  - Memperbaiki komentar pada `tests/chartPriceLineGuard.test.ts` agar tidak memicu false positive pada scanner audit kode.

### 🔄 Pemeliharaan Kode (Refactor & Docs)
- **Modularisasi `DEFAULT_COMMANDS` (#39):**
  - Mengekstrak registrasi command bawaan dari fungsi monolitik `createDefaultCommandDispatcher` menjadi konstanta tingkat modul untuk meningkatkan maintainability dan code health.
- **Standardisasi Workflow Rilis & Otomasi Logging MCP:**
  - Pembaruan skill otomasi rilis dengan validasi pre-flight git, verifikasi changelog, dan integrasi pencatatan Second Brain langsung melalui Obsidian MCP.

## [0.11.0] - 2026-10-13

### 🚀 Ditambahkan (Added)
- **Alur Price Alert Interaktif & Form Decoupling (#20, #21):**
  - Mengisolasi inisialisasi modal alert menggunakan transisi pembukaan satu kali (`lastIsOpen` + `untrack`), mengeliminasi bug reset input harga manual dan focus loop saat tick WebSocket pasar masuk.
  - Tombol preset offset persentase cepat (-10%, -5%, -1%, +1%, +5%, +10%) terhadap harga pasar live.
  - Mode penyuntingan alert in-place (`editingAlert`) langsung dari daftar Price Alerts di Right Dock Rail.
  - Garis batas alert interaktif pada kanvas grafik (*Draggable Alert Line*) yang dapat digeser secara vertikal secara real-time 60 FPS untuk mengatur target harga baru tanpa membuka dialog, dilengkapi chime audio (`playSuccessPip`) dan notifikasi toast.
- **Persistent Price Line Guard pada Kanvas Grafik (#22):**
  - Perlindungan otomatis garis harga terakhir (*Last/Current Price Line*) agar tidak hilang saat berganti mode skala (Log/Linear/Auto), invert scale, reset view, maupun switching multi-chart split panes.
  - Injeksi otomatis `priceScale.currentPriceLine = true` pada setiap mutasi konfigurasi kanvas Vela dan penegakan verifikasi scene renderer saat lilin baru diterima.
- **Mesin Pencarian Simbol Multi-Tier dengan Offline Cache & Dynamic Online Fallback (#23):**
  - Mesin *scoring ranking multi-tier* terpadu (`SymbolSearchEngine`) yang memprioritaskan kecocokan prefix ticker (seperti query `"re"` langsung menempatkan `RENDER`, `REEF`, `REQ`, `REN`, `REI` di posisi puncak di atas substring acak).
  - Cache memori lokal yang memberikan respons pencarian instan (< 10ms).
  - Sintesis *dynamic online fallback* untuk koin baru/belum terindeks (`{TOKEN}USDT`, `{TOKEN}USDT.P`, `{TOKEN}IDR`).
  - Agregasi pencarian simbol lintas seluruh bursa (Binance Spot & Futures, Indodax IDR, Bitunix).
- **Watchlist Omni-Search Bar & Eksplorasi Simbol Cepat (#24):**
  - Transformasi bilah pencarian Watchlist menjadi *Omni-Search Bar* yang menyaring koin lokal tersimpan sekaligus menampilkan seksi *"Hasil dari Bursa"*.
  - Tombol aksi 1-klik `+` untuk langsung menambahkan instrumen bursa ke watchlist tanpa menutup panel.
  - Klik baris instrumen bursa langsung membuka grafik aset terkait dengan peralihan provider otomatis (Binance/Indodax).
  - Navigasi keyboard penuh (Panah Atas/Bawah, Enter) dengan auto scroll-into-view pada menu pencarian simbol (Ctrl + K) dan Watchlist.

## [0.10.0] - 2026-10-12

### 🚀 Ditambahkan (Added)
- **Integrasi Provider Native Indodax & Pemformatan Rupiah (IDR) (#15):**
  - Penyedia data pasar bawaan untuk bursa lokal Indonesia (Indodax) dengan modul `IndodaxProvider` (kontrak grafik Vela) dan `IndodaxAdapter` (konektor REST ticker/kline).
  - Standarisasi pemformatan angka nominal Rupiah (IDR) dengan tanda pemisah ribuan titik (contoh: `Rp 1.480.000.000`) pada skala harga grafik (`priceScaleLabelService.ts`) serta badge status.
  - Penanganan khusus untuk kripto bernilai mikro (PEPE, SHIB) dalam denominasi IDR tanpa pemotongan desimal signifikan.
- **Subsistem Feed Connection Guard & Banner Peringatan ISP (#16):**
  - Subsistem pengawas proaktif `FeedConnectionGuard` pada `MarketFeedService` untuk mendeteksi kegagalan beruntun, batas waktu koneksi, dan pemblokiran jaringan/ISP (misal blokir Binance di Indonesia).
  - Banner peringatan mengambang non-intrusif pada kanvas grafik (`Chart.svelte`) yang menyediakan aksi satu klik untuk beralih instan ke Indodax atau membuka dialog pengaturan.
  - Indikator status koneksi adaptif pada bilah status bawah (`StatusBar.svelte`).
- **Pencarian Simbol Multi-Quote & Filter Bursa dengan Riwayat Pencarian (#17):**
  - Modal pencarian simbol multi-bursa (`SymbolSearchModal.svelte`) dengan filter bursa (Semua, Binance, Indodax, Custom) dan filter quote currency (Semua, USDT, IDR, USD).
  - Penyimpanan 5 riwayat pencarian terakhir (*recent searches*) secara persisten pada penyimpanan lokal.
  - Normalisasi simbol komprehensif (`BTC/IDR`, `BTCUSDT`, dsb) dengan agregasi data harga live 24h ticker badge.
  - Dukungan navigasi keyboard penuh (Up, Down, Enter, Escape) dan debounce query instan.
- **Watchlist Preset Tab Indodax IDR & Dukungan Endpoint Kustom (#18):**
  - Bilah tab preset kategori pada `WatchlistPanel.svelte`: tab `[Binance USDT]` dan `[Indodax IDR]` untuk navigasi cepat daftar pantauan pasar lokal dan global.
  - Dropdown pemilih provider instan di bilah navigasi utama (`Header.svelte`) untuk berganti penyedia feed secara langsung tanpa membuka pengaturan.
  - Dukungan penambahan endpoint node kustom dengan mekanisme fallback penyimpanan in-memory yang tangguh pada lingkungan pengujian headless.
- **Deep Workspace Layout & Sub-Pane Persistence (#14):**
  - Persistensi mendalam konfigurasi tata letak terminal ke penyimpanan lokal.
  - Menyimpan dan memulihkan proporsi pembagian vertikal sub-pane osilator (`paneWeights`), konfigurasi skala harga (`priceScaleState`), style grafik, bar spacing, panel aktif right dock rail, dan status sinkronisasi layout multi-chart.

### 🔄 Diubah (Changed)
- **Optimasi Kecepatan Eksekusi Test Runner:**
  - Integrasi paket `tsx` ke dalam `devDependencies` dan optimasi npm script sehingga waktu eksekusi unit test terpangkas menjadi ~850 ms.
  - Penambahan unref timer background interval pada provider pasar untuk memastikan proses Node.js langsung keluar tanpa delay setelah assertion pengujian selesai.
  - Peningkatan cakupan unit test suite menjadi 130 tests (16 test suites) yang lolos 100%.

## [0.9.0] - 2026-10-12

### 🚀 Ditambahkan (Added)
- **Deep Keyboard Command Dispatcher (`src/lib/services/commandDispatcher.ts`):**
  - Mengenkapsulasi matching shortcut keyboard, normalisasi modifier lintas platform (Windows/macOS: Ctrl/Cmd, Alt, Shift), input focus guards (mencegah bentrok saat mengetik di input/textarea), dan eksekusi handler.
  - Memusatkan kamus shortcut glosarium ke dalam registry tunggal (*single source of truth*), menggantikan 22+ percabangan `if-else` imperatif di `+page.svelte`.
  - Penambahan unit test suite `tests/commandDispatcher.test.ts`.
- **Modularisasi Komponen Pengaturan ke 7 Submodul Domain (`src/lib/components/settings/`):**
  - Memecah berkas monolitik `SettingsModal.svelte` (sebelumnya 3.871 baris) menjadi modul-modul independen yang bersih:
    - `GeneralTab.svelte`: Notifikasi sistem operasi, audio alert synth, bahasa antarmuka.
    - `AppearanceTab.svelte`: Preset tema (Cyber-Monochrome, Vela, dll), tipografi font UI & monospace, density layout.
    - `ChartTab.svelte`: Sinkronisasi multi-chart layout, timeframe default, countdown bar.
    - `FeedTab.svelte`: Konfigurasi penyedia feed data kripto dan interval polling.
    - `SystemTab.svelte`: Auto-load workspace startup dan manajemen cache lokal.
    - `AboutTab.svelte`: Informasi rilis, platform OS, status updater aplikasi.
    - `HelpTab.svelte`: Glosarium shortcut interaktif dan dokumentasi terminal.
  - Mengurangi ukuran `SettingsModal.svelte` menjadi shell koordinasi ramping (<240 baris).
  - Penambahan unit test suite `tests/settingsModal.test.ts`.
- **Deep Chart Drawing Controller (`src/lib/services/chartDrawingController.ts`):**
  - Mengonsolidasikan pengelolaan tool gambar aktif, adapter kanvas chart aktif, mutasi riwayat undo/redo, penghapusan gambar, dan event hooks ke dalam satu layanan terpadu.
  - Mengeliminasi 15 metode passthrough di `Chart.svelte` dan `+page.svelte`.
  - Terintegrasi langsung dengan `CommandDispatcher` (Alt+H, Alt+F, Alt+M, Alt+R, Alt+B, Ctrl+Z, Ctrl+Y, Esc).
  - Penambahan unit test suite `tests/chartDrawingController.test.ts`.
- **Real-Time Price Scale Overlay Controller (`src/lib/services/priceScaleOverlayController.ts`):**
  - Mengekstrak kalkulasi matematis harga-ke-koordinat-pixel (`priceToY`, `yToPrice`), pelacakan live pointer drag, dan mikro-presisi kripto dari `Chart.svelte`.
  - Mengeliminasi timer polling interval 400ms yang boros daya CPU, digantikan dengan RAF batching scheduler yang sinkron 60 FPS saat terjadi interaksi aktif pengguna (drag pointer, zoom, pan).
  - Penambahan unit test suite `tests/priceScaleOverlayController.test.ts`.

### 🔄 Diubah (Changed)
- **Refactoring Arsitektur Deep Modules (Codebase Design):**
  - Merampingkan antarmuka publik antar komponen terminal dan memperdalam implementasi logika internal sesuai standar *Deep Modules vs Shallow Modules*.
  - Meningkatkan stabilitas dan skalabilitas basis kode secara menyeluruh tanpa regresi fungsionalitas.
  - Menambah total unit test passing menjadi 120 tests (15 test suites).

## [0.8.0] - 2026-10-12

### 🚀 Ditambahkan (Added)
- **Live Drag Real-Time Synchronization untuk Label Skala Harga Sumbu Kanan:**
  - Sinkronisasi dinamis 60 FPS pada badge harga posisi Risk/Reward (Long & Short) serta garis gambar saat anchor target atau stop digeser secara interaktif.
  - Nilai teks harga numerik dan koordinat vertikal (Y) bergerak sejajar dan menempel mulus pada gambar saat proses drag mouse berlangsung.
  - Pendaftaran event resmi engine Vela (`drawing:edited`, `drawing:draft`, `drawing:created`, `drawing:removed`, `drawing:settings`).
  - Mekanisme auto-save SQLite yang hemat I/O hanya saat mutasi selesai (pada `pointerup` / `drawing:edited`).
  - Peningkatan fungsi `formatPriceLabel` untuk presisi multi-desimal aset kripto mikro (< $1) tanpa pembulatan ke `$0.00`.
- **Capture-Phase Global Windows Keyboard Shortcut Dispatcher:**
  - Registrasi listener keyboard global pada `window` Capture Phase (`{ capture: true }`) dengan normalisasi kode fisik tombol (`e.code` dan `e.key`).
  - Menjamin hotkey esensial (`Alt+W`, `Alt+R`, `Alt+E`, `Alt+H`, `Alt+T`, `/`, `F11`, `Shift+F`, `Space`, timeframe chords) merespons seketika tanpa tertelan oleh kanvas WebGL Vela di OS Windows.
  - Dilengkapi *focus guard* yang aman agar tidak mengganggu pengetikan pada input, modal, atau editor Pine Script.
- **Kamus Data & Modal Glosarium Shortcut Keyboard (`F1` / `?`):**
  - Modal panduan interaktif baru (`src/lib/components/ShortcutCheatsheetModal.svelte`) dengan pencarian instan dan 30+ kombinasi tombol terorganisir rapi dalam 6 kategori kerja terminal.
- **Tombol & Shortcut Mundur 1 Bar pada Bar Replay:**
  - Menambahkan kapabilitas mundur 1 lilin (`stepBack`) pada sesi Bar Replay melalui tombol baru di `ReplayBar.svelte` dan shortcut <kbd>ArrowLeft</kbd>.

### 🐛 Diperbaiki (Fixed)
- **Resolusi Inversi Level & Warna Posisi Risk/Reward:**
  - Memperbaiki pemetaan indeks anchor posisi Vela sehingga Take Profit (TP) selalu konsisten berwarna hijau bullish (`#10b981`) dan Stop Loss (SL) selalu konsisten berwarna merah bearish (`#ef4444`) untuk posisi Long maupun Short.
- **Resolusi Badge Harga yang Membeku Saat Pan/Zoom:**
  - Menghubungkan kalkulasi koordinat `getPriceY()` ke event viewport (`wheel`, `pointermove`, `ResizeObserver`, `requestAnimationFrame`), sehingga badge selalu menempel sejajar saat kanvas grafik digeser atau di-zoom.

## [0.7.0] - 2026-10-12

### 🚀 Ditambahkan (Added)
- **Arsitektur UI/UX Docked Structural Shell (ADR 0004):**
  - **Docked Left Rail (44px) (`src/lib/components/DrawingToolbar.svelte`):**
    - Mengubah bilah alat gambar kiri dari komponen melayang (*floating overlay*) menjadi rel struktural *docked* (lebar 44px) yang mendorong kanvas WebGL2 ke kanan, menjamin lilin grafik (*candlestick wicks*) bersih dan tidak pernah tertutup oleh tombol toolbar.
    - Dilengkapi tombol *collapse* halus di footer rel dan shortcut keyboard global <kbd>Alt+T</kbd> melalui modul layanan baru `src/lib/services/leftToolbarService.ts`.
    - Bilah bintang favorit (*Draggable Floating Favorites Bar*) tetap melayang bebas di atas grafik untuk fleksibilitas pengguna.
  - **Permanent Right Dock Rail (38px) (`src/lib/components/RightDockRail.svelte`):**
    - Menghadirkan rel ikon vertikal permanen selebar 38px di tepi paling kanan jendela terminal, selaras dengan standar profesional TradingView.
    - Memuat kluster ikon 32x32px untuk navigasi cepat: Watchlist (Flame), Price Alerts (Bell + badge counter aktif), Object Tree/Layers (Layers + count indikator), Pine IDE shortcut toggle (Code), serta tombol hider chevron di bagian bawah.
  - **Layanan Manajemen State Rel Kanan (`src/lib/services/rightDockService.ts`):**
    - Mengelola status rel kanan (`isOpen`, `activeTab`, `lastOpenedTab`) dengan dukungan navigasi 1-klik untuk membuka/mengganti tab, *click-to-close* saat tab aktif diklik ulang, dan persistensi otomatis ke `localStorage`.
  - **Fixed Viewport-Clamped Flyout Submenu:**
    - Merekayasa ulang posisi submenu flyout alat gambar menggunakan `position: fixed` dengan `z-index: 1000` dan kalkulasi koordinat dinamis dari `getBoundingClientRect()`, membebaskan menu dari batasan pemotongan kontainer scroll (`overflow-y: auto`) sehingga seluruh 70+ alat gambar dapat dipilih dengan mudah.
- **Pengembangan Test Suite Komprehensif (Total 85 Passing Tests):**
    - Penambahan test suite `tests/leftToolbarDock.test.ts` (6 tests) untuk pengujian rel kiri, collapse, dan shortcut <kbd>Alt+T</kbd>.
    - Penambahan test suite `tests/rightDockService.test.ts` (8 tests) untuk pengujian siklus hidup dock rail kanan, click-to-close, canonical control seam, dan rapid multi-tab toggle.

### 🔄 Diubah (Changed)
- **Pembersihan Pusat Kendali Drawer Kanan:**
  - Menghapus tombol canggung melayang dengan teks berotasi `"PANEL"` pada `src/lib/components/WatchlistPanel.svelte`.
  - Menghapus tombol redundan `"Panel"` pada header bilah navigasi atas (`src/lib/components/Header.svelte`), memusatkan seluruh kontrol panel kanan secara kanonikal ke rel dock kanan.
- **Mempertahankan Nilai Inti Terminal Trawangan:**
  - Mempertahankan posisi Pine Script v6 IDE di sisi kanan berdampingan dengan grafik (*side-by-side*), sehingga tinggi vertikal kanvas chart tetap maksimal 100% untuk eksekusi visual strategi secara langsung.
  - Mempertahankan integritas bilah status telemetri ultra-ringan di footer (RAM, FPS, ping RTT, SQLite lokal).

### 🐛 Diperbaiki (Fixed)
- **Resolusi Runtime Error `effect_update_depth_exceeded` di Svelte 5:**
  - Mengganti sinkronisasi dua arah `$effect` pada `WatchlistPanel.svelte` dengan rumus reaktif murni `$derived(propActiveTab ?? internalTab)`.
  - Membungkus registrasi pembaruan feed awal pada `subscribeWatchlistTickers` dan `subscribeActiveTicker` dengan `untrack()` dari Svelte 5, mencegah emisi data cache sinkron memicu rekursi loop reaktif tanpa akhir.
- **Pembersihan Resize Recursion pada Chart:**
  - Menghapus pemanggilan redundan `window.dispatchEvent(resize)` di dalam ResizeObserver `src/lib/components/Chart.svelte` untuk mencegah cascading render loop pada kanvas WebGL2.

---

## [0.6.0] - 2026-10-11

### 🚀 Ditambahkan (Added)
- **Ekspansi 70+ Tools Gambar Teknikal Vela (`src/lib/services/drawingToolsService.ts`):**
  - Mendaftarkan dan mengelompokkan katalog lengkap 70+ tools gambar bawaan library LuxAlgo Vela ke dalam 7 kategori profesional:
    - *Garis & Ray:* Trendline, Ray, Horizontal Line/Ray, Extended Line, Vertical Line, Cross Line, Info Line, Trend Angle, Arrow.
    - *Saluran & Pitchfork:* Parallel Channel, Regression Channel, Flat Top/Bottom, Disjoint Channel, Andrews Pitchfork, Schiff Pitchfork, Modified Schiff, Inside Pitchfork.
    - *Fibonacci & Gann:* Fib Retracement, Extension, Fan, Timezones, Channel, Circles, Arcs, Wedge, Spiral, Gann Box/Square/Fan, Dedekind, Sonic Ratios, Supersonic.
    - *Pola Harmonik & Elliott Wave:* Elliott Impulse Wave (12345), Elliott Correction Wave (ABC), XABCD, ABCD, Head & Shoulders, Gartley, Bat, Butterfly, Crab, Shark, Cypher.
    - *Bentuk & Kuas:* Brush (Freehand Drawing), Highlighter (Stabilo), Polyline, Path, Box (Order Block / FVG), Rotated Rect, Circle, Ellipse, Triangle, Curve, Arc.
    - *Proyeksi, Pengukuran & Volume:* Risk/Reward Long/Short Position, Date & Price Range, Measure Ruler, Magnifier, Anchored VWAP, Fixed Range Volume Profile (FRVP).
    - *Teks & Anotasi:* Text Note, Callout, Sticky Note, Price Note, Comment, Price Label, Signpost, Bull/Bear Marker Arrows, Flags, Icon Stamp.
  - Perluasan skema tipe `DrawingToolType` di `src/lib/types/market.ts` agar kompatibel penuh dengan `@luxalgo/vela`.
- **Fitur Last Used Tool Memory:**
  - Toolbar secara adaptif mengingat tool terakhir yang dipilih dari setiap grup kategori dan otomatis mengganti ikon utama di bilah toolbar luar (`localStorage['trawangan_drawings_last_used']`).
- **Pencarian Cepat dalam Flyout (*Instant Search Filter*):**
  - Kolom input pencarian instan pada sub-menu flyout kategori untuk mempermudah pemilihan alat gambar dari puluhan opsi yang tersedia.
- **Sistem Favorit & Bilah Favorit Melayang Dinamis (*Draggable Floating Favorites Bar*):**
  - Tombol bintang (⭐) pada setiap item flyout untuk menandai tool favorit dengan persistensi ke `localStorage['trawangan_drawings_favorites']`.
  - Bilah mini toolbar horizontal melayang (*Floating Favorites Bar*) ala TradingView yang dapat di-drag & drop bebas ke posisi mana pun di monitor dengan proteksi *clamping* batas layar serta persistensi koordinat (`localStorage['trawangan_drawings_fav_pos']`).
- **Pengujian TDD Komprehensif (Total 71 Passing Tests):**
  - Pembuatan unit test suite baru `tests/drawingToolsService.test.ts` yang menguji katalog, metadata, shortcut, last-used memory, favorites management, search filter, dan kalkulasi batas drag floating bar.

### 🔄 Diubah (Changed)
- **Peningkatan UX Interaksi Toolbar (`src/lib/components/DrawingToolbar.svelte`):**
  - Memperbesar hitbox tombol panah kecil sub-menu (`sub-arrow-btn`) menjadi `14px × 14px` dengan highlight hover yang nyaman.
  - Dukungan interaksi Klik Kanan (`contextmenu`) pada seluruh tombol grup toolbar untuk langsung membuka flyout menu.
  - Mengklik ulang tombol grup yang sedang aktif langsung membuka menu flyout tools terkait.

---

## [0.5.0] - 2026-10-11

### 🚀 Ditambahkan (Added)
- **Timeframe Adapter & Standardisasi Timeframe TradingView (`src/lib/utils/timeframeAdapter.ts`):**
  - Modul konversi dua arah (`toVelaTimeframe` dan `fromVelaTimeframe`) yang menjamin konsistensi representasi timeframe antara antarmuka TradingView, engine Vela, dan REST API bursa.
  - Memperbaiki bug kritis di mana timeframe bulanan (`1M`) tertukar menjadi 1 menit (`1m`) di engine Vela karena sensitivitas huruf kapital.
  - Pemetaan otomatis parameter interval query API klines untuk Binance dan Bitunix Futures (`toExchangeInterval`).
- **Kalkulator Rentang Historis Bar Replay & Lilin On-Demand (`src/lib/services/replay/historicalRange.ts`):**
  - Mesin kalkulasi window epoch (`calculateHistoricalWindow`, `getTimeframeDurationMs`) untuk mengunduh candle masa lampau saat pengguna memilih tanggal di luar batas lilin aktif di kanvas grafik.
  - Status pemuatan baru `loading` pada sesi replay dengan indikator visual animasi *pulse dot* (`loading-stream-badge`) di bilah kontrol ReplayBar.
  - Penghapusan limitasi pemilih tanggal di modal Replay (`ReplayDatePickerModal.svelte`), memungkinkan navigasi tanggal historis secara bebas dengan otomatisasi streaming.
- **Persistensi Workspace Terakhir saat Startup (`src/lib/services/persistence/workspaceService.ts`):**
  - Penambahan opsi preferensi `autoLoadLastWorkspace` pada `AppSettings` (aktif secara default).
  - Penyimpanan ID workspace aktif terakhir (`trawangan_last_workspace_id`) dan pemuatan otomatis layout, chart, dan indikator saat aplikasi di-boot.
  - Integrasi sakelar konfigurasi pada Tab Grafik di modal pengaturan (`SettingsModal.svelte`).
- **Resilient Error Diagnostic Overlay (`src/app.html`):**
  - Dialog pelaporan kesalahan runtime dan unhandled promise rejection bergaya *Obsidian Precision Terminal*.
  - Dilengkapi tombol cepat *Salin Log* ke clipboard dan shortcut penutup <kbd>Esc</kbd> untuk kemudahan pelaporan bug dan stabilitas pengguna.
- **Pengembangan Test Suite (Total 64 Passing Tests):**
  - Penambahan unit test baru di `tests/timeframeAdapter.test.ts`, `tests/replayHistoricalRange.test.ts`, dan `tests/workspacePersistence.test.ts`.

### 🔄 Diubah (Changed)
- **Penyelarasan Sinkronisasi Cell Timeframe:**
  - Pembaruan `Chart.svelte` untuk menyelaraskan perubahan timeframe cell dengan adapter Vela tanpa loop reaktivitas berulang.
- **Automasi CI/CD & Ekstraksi Catatan Rilis:**
  - Penambahan helper `scripts/extract-changelog.cjs` dan workflow skill `/release` untuk rilis otomatis dan deterministik ke GitHub.

---

## [0.4.0] - 2026-10-11

### 🚀 Ditambahkan (Added)
- **Sistem In-App Update Terpadu & SemVer Comparator:**
  - Modul layanan terpusat `src/lib/services/updateService.ts` untuk memeriksa ketersediaan rilis desktop terbaru langsung dari GitHub Releases API tanpa perantara.
  - Komparator SemVer matematis (`compareSemver`) yang presisi untuk membandingkan versi lokal terpasang dengan versi rilis remote.
  - Deteksi platform sistem operasi otomatis (`detectPlatform`) yang menyajikan tautan unduhan langsung untuk installer biner yang sesuai (.exe/.msi Windows, .dmg macOS, .AppImage/.deb Linux).
  - Tampilan kartu pembaruan dinamis (*Dynamic Update Card*) pada Tab Tentang di modal pengaturan: menampilkan perbandingan versi, tanggal rilis, ringkasan catatan rilis (*release notes*), serta tombol unduh installer langsung.
  - Pengecekan otomatis di latar belakang (*silent check*) 3 detik pasca-boot aplikasi dengan indikator pembaruan non-intrusif di Titlebar Header dan StatusBar.
- **Pusat Sumber Kebenaran Versi Terpusat (`src/lib/config/version.ts`):**
  - Variabel versi tunggal (`APP_VERSION`, `APP_NAME`, `APP_RELEASE_TAG`) yang tersinkronisasi langsung dari `package.json`.
  - Integrasi runtime Tauri API (`@tauri-apps/api/app`) untuk membaca versi native desktop dengan fallback otomatis ke konfigurasi terpusat.
- **Arsitektur ADR 0003: Core Architecture & Lightweight Guardrails:**
  - Perumusan dokumen arsitektur resmi [ADR 0003](docs/adr/0003-core-architecture-and-lightweight-guardrails.md) yang mengunci standar performa terminal desktop ultra-ringan (~30-50 MB RAM), isolasi state, dan tata kelola modularitas.
- **Perluasan Unit Test Suite (Total 53 Passing Tests):**
  - Penambahan unit test baru di `tests/updateService.test.ts` untuk memverifikasi logika komparasi SemVer, deteksi OS, dan integritas format `APP_VERSION`.

### 🔄 Diubah (Changed)
- **Standardisasi Galeri Showcase & Sinkronisasi Aset:**
  - Pembaruan 4 set tangkapan layar antarmuka resolusi tinggi: Terminal Charting Utama (`main.png`), Pine Script v6 Editor (`pine-editor.png`), Pengaturan Terminal & Data Feed (`setting.png`), dan Tentang / Preset Tema (`about.png`).
  - Sinkronisasi galeri 4 tab interaktif pada showcase landing page (`docs/index.html`) dan `README.md`.
  - Penghapusan versi statis hardcoded pada landing page publik agar tombol unduh dan CTA selalu relevan tanpa perlu diedit manual di setiap rilis.

---

## [0.3.1] - 2026-10-11

### 🚀 Ditambahkan (Added)
- **Persistensi Penuh Konfigurasi Multi-Chart:**
  - Konfigurasi sinkronisasi multi-chart (`syncConfig`: crosshair, viewport, symbol, drawings, indicators) kini otomatis tersimpan di `localStorage` dan dipulihkan kembali saat aplikasi dibuka ulang melalui helper `resolveAppSettings`.
  - Integrasi dua arah: pengubahan toggle sinkronisasi di bilah header maupun di dialog pengaturan langsung menyinkronkan memori dan penyimpanan secara persisten.
- **Seksi Baru Pengaturan Workspace & Multi-Chart:**
  - Penambahan seksi *"Perilaku Workspace & Sinkronisasi Multi-Chart"* pada Tab Grafik di modal pengaturan (`SettingsModal.svelte`).
  - Toggle terpusat untuk Auto-Save Workspace otomatis yang tersinkronisasi dua arah dengan header.
  - 5 kartu toggle kontrol bawaan sinkronisasi multi-chart (Kursor Crosshair, Gerakan Waktu Viewport, Simbol Pasar/Pair, Objek Gambar, dan Duplikasi Indikator).
- **Kebijakan Timeframe Bawaan pada Layout Split/Grid:**
  - Penerapan `defaultTimeframe` otomatis ke setiap cell/panel baru yang di-generate pada layout grid (`applyLayoutTimeframePolicy`).
  - Chart aktif yang sedang dianalisis tetap mempertahankan timeframe berjalan pengguna tanpa ter-reset.
- **Pengembangan Test Suite (Total 50 Unit Tests Passing):**
  - Penambahan pengujian unit komprehensif di `tests/persistence.test.ts` (uji persistensi `syncConfig` & `autoSaveWorkspace`) dan `tests/multiChartSync.test.ts` (uji alokasi timeframe cell baru layout grid).

### 🔄 Diubah (Changed)
- **Rebalancing UI Header: Tombol Langsung Indikator:**
  - Tombol aksi Alert di bilah kanan header digantikan langsung dengan tombol **Indikator** (`<Layers />`, label `Indikator`, dan badge jumlah indikator aktif `count-badge`) yang membuka perpustakaan indikator Pine Script v6 secara instan.
  - Tombol aksi pembuatan **Price Alert** dipindahkan ke slot pertama menu dropdown *Actions* (`ActionsMenu.svelte`) lengkap dengan label shortcut `Alt+A` dan tetap terintegrasi via panel samping dan klik kanan kanvas grafik.

---

## [0.3.0] - 2026-10-11

### 🚀 Ditambahkan (Added)
- **Multi-Chart Layouts & Grid Selector:**
  - Menu pemilihan tata letak grid multi-chart interaktif (`WorkspaceLayoutMenu.svelte`, `LayoutGridSelector.svelte`) dengan visualisasi live preview: 1 Single Chart, 2 Split Horizontal, 2 Split Vertikal, 3 Grid (1 Besar + 2 Kecil), dan 4 Grid (2x2 Quad).
  - Alur pergantian layout mulus dengan retensi state simbol dan interval pada panel yang sedang terfokus.
- **Auto-Clone & Rekonsiliasi Indikator Lintas Panel:**
  - **Auto-Clone Indikator saat Ekspansi Layout:** Panel/cell baru otomatis menduplikasi dan mewarisi seluruh konfigurasi indikator dari chart utama aktif ketika beralih ke mode multi-chart.
  - **Rekonsiliasi Indikator Otomatis:** Menyelaraskan seluruh follower cell dengan chart induk saat sinkronisasi indikator diaktifkan kembali.
  - **Kontrol Sinkronisasi Independen:** Pengaturan terpisah untuk Toggle Kursor Crosshair (`syncCursor`) dan Toggle Viewport Range (`syncViewport`).
- **Persistensi Pengaturan Lilin & Fitur "Simpan sebagai Default":**
  - Opsi *"Simpan sebagai Default"* dan *"Reset ke Default"* pada dialog konfigurasi lilin VelaChart (warna lilin bullish/bearish, border, wick, background canvas, grid line).
  - Penyimpanan preferensi offline di SQLite lokal dan storage adapter sehingga kustomisasi lilin tetap awet saat aplikasi dimulai ulang atau beralih simbol.
- **Pusat Bantuan Shortcut Keyboard & Navigasi Cepat:**
  - Tab "Shortcut" interaktif pada modal Pengaturan (`SettingsModal.svelte`) yang merangkum seluruh tombol pintas terminal (Navigasi simbol, Timeframe, Toggle Pine IDE, Fullscreen, Drawing tools).
- **SEO & Web Indexing Metadata di Landing Page:**
  - Penambahan `sitemap.xml`, `robots.txt`, verifikasi Google Search Console, URL kanonikal, serta schema terstruktur JSON-LD `SoftwareApplication` di `docs/index.html`.
- **Pengembangan Test Suite (Total 47 Unit Tests Passing):**
  - Penambahan 9 unit test baru: `tests/multiChartSync.test.ts` (8 skenario komprehensif menguji auto-clone indikator, rekonsiliasi, kursor eksternal, dan integrasi setting Vela) serta pengujian persistensi default grafik.

### 🔄 Diubah (Changed)
- **Pemisahan Modular Header & Titlebar:**
  - Dekomposisi titlebar header menjadi submodul mandiri (`ActionsMenu.svelte`) serta pemisahan pemilih grid tata letak ke dalam popover grid khusus yang ergonomis.
- **Peningkatan Manajemen Memori Pine IDE & Indikator:**
  - Pencegahan memory leak dan instance stacking saat skrip indikator diperbarui atau dihapus berkali-kali pada kanvas VelaChart.
  - Mode docking Pine IDE side panel dengan pembatasan lebar aman (340px - 850px) dan eliminasi efek circular reactivity.
- **Responsivitas Interaksi Kanvas VelaChart:**
  - Optimalisasi event handling menu klik kanan (Chart Context Menu) dengan ambang batas jitter mouse agar tidak memicu panning grafik.

### 🐛 Diperbaiki (Fixed)
- **Pencegahan Layar Putih (Blank Screen) Pasca-Build:**
  - Penambahan background dasar gelap inline `#0F0F0F` di `src/app.html` dan visualizer darurat runtime untuk mencegah tampilan blank saat startup Windows WebView2.
  - Pengaktifan fitur `"devtools"` pada konfigurasi Tauri untuk mempermudah audit devtools jika diperlukan.
- **Sinkronisasi Reaktif Workspace:**
  - Perbaikan alur clean-slate load workspace dan penanganan overwrite saat auto-save tata letak grafik.

---

## [0.2.0] - 2026-10-10

### 🚀 Ditambahkan (Added)
- **Landing Page Mandiri di `docs/`:**
  - Halaman showcase modern (`index.html`, `style.css`, `app.js`) dengan arsitektur mandiri yang siap disajikan langsung via GitHub Pages.
  - Deteksi sistem operasi pengunjung (Client OS Detection) otomatis untuk tombol CTA unduh installer (`.exe`, `.dmg`, `.AppImage`).
  - Galeri interaktif dengan live screenshot tabs (Terminal Charting, Pine Editor, Preset Multi-Tema).
  - Tabel komparasi fitur eksplisit *Zero-Paywall Parity* vs platform komersial berbayar.
- **Aset Visual & Brand Identity:**
  - Banner hero resmi [`banner.png`](static/banner.png) beresolusi tinggi dengan skema warna signature.
  - Logo monogram `tr` dalam varian SVG (`logo-full.svg`, `logo-icon.svg`, `no background.svg`) dan icon multi-resolusi.
  - Screenshot antarmuka asli di `static/screenshots/` (`main.png`, `pinescript.png`, `about.png`).
- **Dokumentasi & Standar Arsitektur:**
  - [ADR 0002](docs/adr/0002-distribution-and-landing-page-strategy.md): Keputusan strategi distribusi biner via GitHub Releases dan hosting landing page mandiri via GitHub Pages.
  - [ADR 0001](docs/adr/0001-brand-identity-and-theming-system.md): Standarisasi identitas brand, tema bawaan, dan batasan ruang lingkup *Pure Charting Scope*.
  - [GLOSSARY.md](GLOSSARY.md): Kamus domain bahasa resmi (*Penerawangan*, *Zero-Paywall Parity*, *Theme Preset*).
- **Fitur Charting & Modul Inti:**
  - **Multi-Chart Synchronization Engine:** Sinkronisasi kursor crosshair dan viewport lilin lintas multi-panel kanvas.
  - **Deep Telemetry Module:** Pemantauan real-time latensi jaringan multi-provider (Binance, Bitunix, Hyperliquid), FPS WebGL2, dan konsumsi memori.
  - **Deep Replay Session:** Mode simulasi pemutaran pergerakan candle bar-by-bar untuk pengujian strategi historis.
  - **Penyimpanan Offline SQLite Lokal:** Manajemen penyimpanan drawing tools, watchlist, dan konfigurasi chart di layer Rust tanpa pelacak cloud.
  - **Preset Multi-Tema:** Penambahan tema *Signature Cyber-Monochrome* (`#0F0F0F` + `#FF69B4`), Binance Classic, Bitunix Neon, TradingView Pro, dan Coinglass Dark.
  - **Unit Test Suite:** Penambahan 38 unit test menyeluruh yang memvalidasi integritas persistensi, telemetri, sinkronisasi chart, dan tema.

### 🔄 Diubah (Changed)
- **Perombakan Total `README.md`:** Menambahkan banner visual, badge status ekosistem, tabel komparasi fitur transparan, ulasan filosofis budaya Jawa *Penerawangan* (ꦠꦿꦮꦔꦤ꧀), serta panduan pengembang lokal dan rilis.
- **Penyelarasan Workflow Rilis (`.github/workflows/release.yml`):**
  - Standarisasi penulisan nama brand menjadi huruf kecil `release trawangan` dan `trawangan <tag>`.
  - Format `releaseBody` otomatis yang kaya informasi, memuat ringkasan fitur tanpa paywall dan petunjuk unduhan biner per OS.
- **Refactoring Header & Titlebar:** Memecah komponen titlebar monolitik menjadi sub-komponen terpisah dengan batas antarmuka yang bersih.
- **Market Feed Adapters:** Peningkatan modularitas subscription WebSocket dan REST fallback multi-exchange.

---

## [0.1.0] - 2026-10-09

### 🚀 Ditambahkan (Added)
- Rilis perdana fondasi shell desktop native berbasis Tauri v2 (Rust) dan Svelte 5 (Runes).
- Integrasi kanvas WebGL2 LuxAlgo Vela Charting Engine untuk rendering candlestick berkecepatan tinggi.
- Integrasi PineTS v6 Web Worker untuk eksekusi skrip indikator Pine Script di lingkungan terisolasi.
- Alur CI/CD GitHub Actions matrix awal untuk build multi-platform otomatis (Windows, Linux, macOS).
