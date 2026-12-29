# trawangan Domain Glossary

trawangan adalah aplikasi desktop native ultra-ringan untuk analisis teknikal, charting kripto multi-provider, dan eksekusi Pine Script v6 tanpa paywall.

## Core Language

**trawangan**:
Terminal charting pasar kripto berbasis desktop (Tauri v2 + WebGL2) yang berfokus murni pada analisis teknikal, visualisasi grafik, dan pengujian strategi. Ditulis dengan huruf kecil.
_Avoid_: Trawangan, TRAWANGAN, Exchange, Broker, Trading Platform

**Penerawangan**:
Filosofi inti produk yang diambil dari bahasa Jawa (ꦠꦿꦮꦔꦤ꧀), merujuk pada kapabilitas trader untuk melihat menembus kabut manipulasi dan kebisingan pasar melalui visualisasi data presisi.
_Avoid_: Spekulasi, Tebak-tebakan

**Pure Charting Scope** *(SUPERSEDED / Digantikan oleh **Opt-In Execution Bridge**)*:
[Digantikan] Dahulu merupakan batasan produk fase awal yang melarang seluruh koneksi akun broker dan eksekusi order. Saat ini `trawangan` tetap memakai mode murni charting secara default, namun mengizinkan aktivasi **Opt-In Execution Bridge** setelah pengguna membuka gerbang pengaturan kredensial secara eksplisit.
_Avoid_: Always-on trading bot, Forced brokerage login, Paywalled execution

**Opt-In Execution Bridge**:
Subsistem koneksi dan eksekusi order opsional ke bursa/broker (Binance, Bitunix, dan jembatan lokal MT5/CFD) yang secara bawaan nonaktif total (*zero UI footprint*), hanya aktif setelah pengguna menyelesaikan gerbang konfigurasi kredensial 3 langkah, dan terpisah secara tegas dari **Trading Plan Lifecycle** agar setiap penempatan order tetap berupa aksi manual eksplisit dari pengguna.
_Avoid_: Plan-linked auto-execution, Default trading terminal, Cloud trade relay, Auto-trading bot

**Manual Order Ticket**:
Panel penempatan order mandiri (*Market / Limit / Stop*, ukuran Lot/Quantity, Leverage, SL/TP, serta manajemen posisi dan order aktif) yang hanya muncul ketika **Opt-In Execution Bridge** diaktifkan dan tidak pernah mengeksekusi transaksi secara otomatis dari gambar rencana perdagangan di kanvas.
_Avoid_: Auto-trade plan button, One-click plan execution, Embedded plan order trigger

**Local MT5 Socket Bridge**:
Jembatan komunikasi lokal (*localhost* `127.0.0.1`) berbasis skrip *Expert Advisor* (`TrawanganMT5Bridge.mq5`) yang menghubungkan `trawangan` langsung ke terminal desktop MetaTrader 5 untuk eksekusi manual pada broker CFD tanpa server perantara cloud.
_Avoid_: Third-party paid cloud relay, Proprietary CFD lock-in

**Docked Thesis Preview**:
Sub-mode pratinjau visual kartu tesis rencana perdagangan yang terintegrasi permanen di dalam tab `Plan` pada panel dock kanan, menggantikan kartu tesis melayang di atas kanvas grafik agar area candlestick bebas dari halangan visual.
_Avoid_: FloatingThesisCard, Canvas thesis overlay, Popup thesis modal

**Arekan Localization Engine**:
Sistem lokalisasi tiga bahasa (`jv` Jawa Ngoko Arekan sebagai bahasa utama/default, `id` Bahasa Indonesia, dan `en` Bahasa Inggris) yang menerjemahkan antarmuka terminal, tutorial onboarding, README, serta landing page dengan tetap mempertahankan istilah teknis pasar standar internasional.
_Avoid_: Krama Inggil formal Javanese, Single-language UI, Forced machine translation of trading terms

**Startup Spotlight Tour**:
Alur orientasi interaktif saat peluncuran awal (*first-run onboarding*) yang memandu pengguna memilih bahasa dan tema, lalu menyoroti area kerja esensial terminal secara bertahap dengan kemampuan diputar ulang kapan saja dari menu bantuan.
_Avoid_: Static text manual, Unskippable video intro, External docs redirect

**Theme Preset**:
Paket konfigurasi visual yang mengatur skema warna kanvas, garis grid, tipografi, serta warna badan, batas, dan sumbu candlestick.
_Avoid_: Skin, Template

**Signature Palette**:
Palet warna default trawangan yang menggunakan latar belakang ultra-gelap (`#0F0F0F`), candlestick bullish putih gading (`#F7F7F7`), dan candlestick bearish serta aksen brand hot pink (`#FF69B4`).
_Avoid_: Green/Red default, Normal theme

**Brand Typography**:
Standar tipografi identitas nama brand `trawangan` yang menggunakan font *Plus Jakarta Sans Extra Bold* (weight 800) untuk mencerminkan proporsi geometris logo monogram.
_Avoid_: Generic sans-serif, Serif, All-caps styling

**Zero-Paywall Parity**:
Prinsip penyediaan kapabilitas analisis teknikal tingkat lanjut—termasuk jumlah indikator aktif tanpa batas pada satu kanvas, watchlist kustom tanpa kuota, dan eksekusi Pine Script v6 lokal—tanpa pungutan biaya langganan atau restriksi fitur berbayar.
_Avoid_: Freemium, Trial period, Paywalled indicators

**Docked Structural Shell**:
Pola tata letak antarmuka di mana bilah alat gambar kiri dan bilah widget kanan terpasang secara struktural pada tepi jendela aplikasi, bukan sebagai widget yang melayang di atas kanvas candlestick.
_Avoid_: Floating toolbar overlay, Floating tool pill

**Right Dock Rail**:
Bilah rel ikon vertikal permanen di sisi kanan layar untuk navigasi instan satu klik antara Watchlist, Price Alerts, Object Tree, dan Pine IDE.
_Avoid_: Floating panel button, Rotating label button, Collapsed panel toggle

**Pane Proportion**:
Rasio vertikal antara kanvas grafik lilin utama dan sub-pane indikator osilator di bawahnya yang diatur via bilah pemisah dan tersimpan di workspace.
_Avoid_: Panel split ratio, Chart height percent

**Feed Connection Guard**:
Subsistem pengawas konektivitas data feed yang mendeteksi kegagalan jaringan atau pemblokiran ISP secara proaktif dan menyediakan mekanisme pengalihan bursa cadangan.
_Avoid_: Network monitor, Error catcher

**Multi-Quote Pair**:
Pasangan perdagangan aset kripto dengan berbagai mata uang kuotasi (seperti IDR, USDT, USD) yang dapat dicari dan dianalisis lintas bursa.
_Avoid_: Fiat pair, Non-USDT pair

**Omni-Search Watchlist** *(DEPRECATED / Dihapus pada Spec #164, Tiket #167)*:
[Dihapus] Dahulu merupakan bilah input pintar pada bilah sisi Watchlist yang menyatukan penyaringan instrumen lokal tersimpan dengan eksplorasi instrumen global bursa multi-provider secara real-time. Pencarian pair global saat ini terpusat melalui **Header**, pintasan **Ctrl+K**, dan **Type-to-Search Canvas Guard**.
_Avoid_: Local filter only, Disconnected search modal

**Draggable Alert Line**:
Garis visual horizontal penanda sinyal batas harga pada kanvas grafik yang dapat digeser (drag-and-drop) secara interaktif untuk memperbarui level target harga secara instan tanpa dialog modal.
_Avoid_: Static alert line, Read-only alert badge

**OHLC Magnet Snapping**:
Mekanisme penambatan koordinat harga interaktif (pada garis alert dan alat gambar Long/Short) secara otomatis ke level Open, High, Low, atau Close lilin candlestick terdekat saat kursor berada dalam radius ambang toleransi.
_Avoid_: Freeform floating price, Unsnapped drag, Raw pixel coordinate

**Tick-Aligned Price Guard**:
Mekanisme pembulatan dan sanitasi harga otomatis yang menjamin seluruh penempatan target alert dan titik pengukuran posisi Long/Short selalu selaras dengan kelipatan ukuran tick (*tick size*) instrumen bursa aktif, mengeliminasi angka desimal acak yang berlebihan.
_Avoid_: Arbitrary float precision, Infinite decimal prices, Raw float coordinate

**Persistent Price Line Guard**:
Mekanisme pertahanan di subsistem grafik yang menjamin garis harga terkini (last price line) tetap aktif dan terhindar dari reset senyap saat mutasi konfigurasi kanvas, pergantian timeframe, atau perubahan tata letak sel.
_Avoid_: Disappearing price line, Flaky last price

**Type-to-Search Canvas Guard**:
Kapabilitas deteksi keystroke alfanumerik instan langsung pada kanvas grafik yang memicu pembukaan modal pencarian simbol dengan karakter pertama terisi otomatis (meniru ergonomi standar TradingView) tanpa harus menekan kombinasi `Ctrl+K`.
_Avoid_: Modal shortcut only, Hidden search trigger

**Chart Timezone Sync**:
Mekanisme transmisi preferensi zona waktu pengguna (default `Asia/Jakarta` UTC+7) secara reaktif ke seluruh sel WebGL2 kanvas grafik Vela dan sumbu waktu horizontal lilin.
_Avoid_: Static UTC chart, Disconnected timezone

**Adaptive UI Typography Scale**:
Sistem penskalaan visual antarmuka terminal modular yang menjamin seluruh panel antarmuka, label instrumen, skala sumbu harga/waktu, serta seluruh label metrik dan anotasi otomatis di kanvas grafik (seperti rasio R:R posisi Long/Short, pengukuran rentang, rasio Fibonacci, pola harmonik, info line, dan pengukur cepat) membesar atau mengecil secara seragam dan proporsional sesuai konfigurasi ukuran huruf dan kerapatan layar pengguna, sambil tetap menghormati ukuran kustom per objek jika ditetapkan secara eksplisit.
_Avoid_: Fixed pixel text, Rigid layout, Hardcoded canvas metric size

**Hand-Pull Pan Mode**:
Mode navigasi grafik interaktif yang mengubah kursor menjadi tangan cengkeram (`grab`/`grabbing`) dan mengisolasi gestur geser kanvas sepenuhnya dari manipulasi atau seleksi titik jangkar objek gambar.
_Avoid_: Canvas scroll mode, Dragging tool, Screen pan

**Zero-Omission Drawing Suite**:
Prinsip penyediaan 100% seluruh 68 varian alat gambar analitikal dan utilitas bawaan engine Vela secara lengkap di bilah alat gambar Trawangan tanpa pengurangan fitur.
_Avoid_: Partial toolset, Basic drawing kit, Reduced tools

**Exchange-Aware Drawing Isolation**:
Prinsip pengisolasian layer coretan gambar teknikal secara mutlak pada kombinasi bursa dan simbol (`providerId:symbol`), menjamin analisis pada satu bursa tidak mencemari kanvas bursa lain.
_Avoid_: Global drawing layer, Shared exchange shapes, Mixed canvas drawings

**Exchange-Aware Watchlist**:
Format entitas daftar pantau instrumen yang mengikat bursa asal (`providerId:symbol`), memungkinkan pemantauan instrumen yang sama dari berbagai bursa secara berdampingan tanpa saling menimpa.
_Avoid_: Raw symbol watchlist, Single exchange watchlist

**Multi-Provider Watchlist Polling Multiplexer**:
Mekanisme polling harga berkala pada daftar pantau yang secara otomatis mengelompokkan instrumen per bursa asal dan menyalurkannya ke adapter yang tepat, mencegah kegagalan polling palsu (*Network Error/Stalled Feed*).
_Avoid_: Uniform provider polling, Misrouted feed request

**Unified Object Tree**:
Panel hierarki terpadu pada bilah dock kanan terminal trawangan yang memvisualisasikan layer indikator aktif dan seluruh objek coretan gambar teknikal dengan kontrol visibilitas individual, penguncian, penyorotan dua arah kanvas, serta konfigurasi parameter.
_Avoid_: Split indicator list, Floating drawing manager, Disconnected layers

**Chart Deep Link Bridge** *(DEPRECATED / Dihapus — Spec #164, Tiket #169)*:
[Dihapus] Dahulu merupakan subsistem penangkap tautan platform charting eksternal (TradingView, Binance, Bybit) berbasis skema URI native `trawangan://` dan skrip browser pendamping (*companion script*) yang mengekstraksi bursa serta simbol untuk diarahkan langsung ke chart trawangan. Listener loopback HTTP lokal `127.0.0.1:47831` pada `src-tauri/src/bridge.rs` (beserta `focus_main_window` dan `tradingViewBridgeService.ts`) merupakan subsistem aktif terpisah untuk *single-instance* dan penerimaan simbol lokal, bukan *dead code* dari fitur yang dihapus ini.
_Avoid_: External link scraper, Browser tab sniffer, Manual symbol re-entry

**Smart Clipboard Watcher** *(DEPRECATED / Dihapus — Spec #164, Tiket #169)*:
[Dihapus] Dahulu merupakan modul pengawas papan klip lokal pada trawangan yang secara pasif mendeteksi penyalinan URL platform charting kripto serta menampilkan notifikasi toast konfirmasi cepat untuk membuka simbol terkait dalam 1 klik.
_Avoid_: Aggressive clipboard hijacker, Silent auto-navigating watcher

**Multi-Provider Fallback Routing** *(DEPRECATED / Dihapus — Spec #164, Tiket #169)*:
[Dihapus] Dahulu merupakan mekanisme resolusi data feed untuk tautan eksternal pada *Chart Deep Link Bridge* yang memprioritaskan bursa sumber (misal Binance) dan mengalihkan ke bursa cadangan (Bitunix, Indodax, Bybit). Untuk pengalihan feed aktif aplikasi saat ini, lihat **Feed Connection Guard** dan **Dynamic Feeder Context**.
_Avoid_: Hard failing feed, Blank chart error

**Multi-Watchlist Registry**:
Mekanisme pengelolaan banyak daftar pantau independen dalam satu terminal, memungkinkan pengguna mengisolasi konteks analisis (seperti Portofolio Spot, Futures Scalp, Altcoin Ecosystem, dan Indodax IDR) via bilah popover selektor tanpa risiko data saling menimpa.
_Avoid_: Single global watchlist, Overwriting preset lists

**Watchlist Section Divider**:
Baris penanda kategori struktural di dalam sebuah daftar pantau yang mengelompokkan instrumen sejenis, mendukung status lipat/bentang (*collapse/expand*), dan secara otomatis diabaikan oleh subsistem polling pasar agar tidak memicu permintaan ticker palsu.
_Avoid_: Fake ticker row, Hardcoded section, Flat uncategorized list

**Native Volume Overlay**:
Visualisasi histogram volume berbasis WebGL2 yang di-render langsung di sub-lapisan dasar kanvas harga utama oleh engine grafik tanpa alokasi thread worker Pine Script tambahan, menghasilkan pembacaan likuiditas ultra-efisien 60 FPS.
_Avoid_: Scripted volume panel, Detached volume sub-pane, Heavy volume worker

**Session VWAP**:
Indikator analisis teknikal berbasis Pine Script yang menghitung rata-rata harga terbobot volume kumulatif dengan mekanisme *reset* otomatis pada awal sesi hari perdagangan bursa (exchange timezone), dilengkapi pita deviasi standar untuk membaca batas nilai wajar institusional.
_Avoid_: Rolling VWAP, Fixed-window moving average, Raw average price

**Hybrid Asset Logo Engine**:
Mesin resolusi visual identitas koin dengan strategi multi-tier (CDN cache publik, bundle lokal koin utama, dan monogram avatar bergradien warna) untuk memastikan setiap simbol selalu memiliki representasi visual tanpa risiko gambar rusak.
_Avoid_: Static icon pack, Broken image fallback, Missing coin icon

**Dual-Asset Badging**:
Pola visualisasi instrumen perdagangan di mana logo aset dasar (base asset) ditampilkan dominan dengan penanda mini logo aset kuotasi (quote asset) di sudut bawah, khususnya untuk pasangan kripto-ke-kripto atau non-USDT.
_Avoid_: Single coin badge, Merged text icon, Unbadged pair

**Adaptive Quote Parser**:
Mekanisme pemecahan simbol cerdas yang mengekstraksi base asset dan quote asset dari delimiter eksplisit maupun sufiks kuotasi yang dikenal (seperti USDT, IDR, BTC, USDC) tanpa memaksakan kuotasi default.
_Avoid_: Forced USDT affix, Rigid pair string, Hardcoded quote assumption

**Venue Capability Guard**:
Aturan validasi pasar yang membatasi pembuatan atau perutean jenis instrumen (seperti Spot vs Perpetual) sesuai dengan kontrak riil yang disediakan bursa asal.
_Avoid_: Blind perpetual routing, Synthetic contract 404, Fake perp symbol

**Crypto-Denominated Precision**:
Skema pemformatan harga dan label sumbu nilai dengan satuan mata uang kripto (seperti Satoshi / ₿) dan presisi dinamis hingga 8 desimal untuk pasangan perdagangan antar-kripto.
_Avoid_: Dollar-formatted crypto, Truncated satoshi, Fiat-only price scale

**Branded Snapshot Frame**:
Format tangkapan visual grafik yang membungkus kanvas dengan padding latar minimalis dan bilah atribusi metadata di bagian bawah (logo resmi aplikasi, identitas profil trader opsional, simbol, timeframe, bursa, harga, dan timestamp), menghasilkan kartu gambar siap bagikan dengan opsi tanda air keamanan di area kanvas.
_Avoid_: Raw screen dump, Untagged chart

**Attribution Bar**:
Bilah metadata terpadu di sisi bawah Branded Snapshot Frame yang merangkum identitas brand `trawangan`, instrumen aktif, interval waktu, harga pasar terkini, stempel waktu lokal pengguna, serta atribusi profil kustom trader.
_Avoid_: Footer watermark, Copyright banner

**Trader Profile Attribution**:
Identitas personal trader (foto profil/avatar, nama pengguna, dan deskripsi singkat/handle media sosial) yang disematkan secara elegan pada bilah atribusi tangkapan layar untuk personal branding dan keaslian analisis.
_Avoid_: Anonymous watermark, Fixed author tag

**Security Watermark**:
Tanda air proteksi semi-transparan (teks identitas atau logo personal) yang dirender di lapisan latar kanvas grafik di belakang candlestick saat ekspor maupun tampilan kerja untuk mencegah pencurian atau klaim sepihak analisis teknikal di media sosial.
_Avoid_: Opaque watermark, Distracting overlay

**Custom Canvas Background**:
Lapisan latar visual kanvas grafik (warna solid kustom maupun gradien vertikal) yang dapat disetel langsung dari menu pengaturan tema tanpa mengganggu kontras elemen candlestick dan sumbu harga.
_Avoid_: Hardcoded theme background only, Fixed chart canvas fill

**Themed Thesis Overlay**:
Komponen visual kartu tesis rencana perdagangan pada **Docked Thesis Preview** di tab `Plan` dan panel samping snapshot yang secara reaktif menurunkan warna latar permukaan, batas, dan kontras tipografi dari latar **Chart Canvas Theme** aktif, menjamin keterbacaan penuh tanpa tabrakan warna meskipun tema aplikasi dan kanvas dipisahkan.
_Avoid_: FloatingThesisCard, Hardcoded obsidian card, Desynced plan theme, App-bound thesis card, Foreground-filled card

**Quick Snapshot Action**:
Aksi satu klik atau pintasan keyboard (`Ctrl+Shift+S`) untuk menyalin grafik ke clipboard sistem atau menyimpannya langsung sebagai file PNG dengan umpan balik visual notifikasi toast.
_Avoid_: Snipping tool, Print screen, Screen grabber

**Deterministic Trading Plan Ingestion**:
Mekanisme penguraian teks rencana perdagangan berbasis aturan luring (*zero-LLM*) yang mengekstrak arah posisi (Bias), tingkat harga (Entry, Stop Loss, Target Profit bertingkat), dan rasio risiko/imbalan (R-multiple) secara instan dan deterministik dari format tabel Markdown maupun teks terstruktur.
_Avoid_: OCR plan parser, LLM plan extractor, AI signal reader

**Context Zone**:
Area likuiditas institusional (FVG, Order Block, Inducement, Demand, Supply) yang diekstrak secara otomatis dari rencana trading dan digambar ke kanvas grafik sebagai kotak berdensitas optik ultra-rendah (fill opacity 0.04 dan border 0.25) guna mengeliminasi tabrakan visual saat banyak zona bertumpuk (*stacked*), serta secara tegas membedakan POI mitigasi dari kotak Dealing Range makro.
_Avoid_: Opaque zone, Dealing range box, Blind FVG overlay

**Zone Polarity**:
Atribut polaritas visual mandiri pada setiap Context Zone (Bullish hijau `#00FF88`, Bearish pink `#FF69B4`, atau Neutral abu-abu `#A0A0A0` untuk Inducement) yang ditentukan langsung oleh karakteristik struktural zona terkait, bukan mengikuti bias posisi trading plan induk, menjaga kejelasan konfluensi saat mitigasi zona berlawanan arah terjadi.
_Avoid_: Bias-locked zone color, Monochromatic zone fill

**Multi-Target Position Plan**:
Visualisasi gambar terpadu pada kanvas grafik yang memetakan rencana posisi trading dengan titik masuk tunggal, tingkat batas risiko (Stop Loss), dan target keuntungan bertingkat (TP1, TP2, dst.) yang dilengkapi label harga serta metrik R-multiple untuk tiap jenjang target.
_Avoid_: Single-target position only, Disjointed position boxes, Cluttered trade lines

**Custom Theme Palette**:
Objek konfigurasi skema warna kustom 9 dimensi yang mencakup 6 atribut lilin individual (badan, sumbu, dan garis tepi untuk kondisi bullish dan bearish) serta 3 atribut visual umum (background, foreground, text) yang diterapkan serentak ke UI Trawangan, Pine Editor, dan kanvas WebGL2 Vela.
_Avoid_: Partial candle override, Disconnected UI palette, Fixed wick color

**Unified Token Engine**:
Subsistem injeksi token styling yang menyinkronkan token CSS aplikasi (`--bg-*`, `--text-*`, `--border-*`), token runtime Vela (`--vela-*`), serta compartment CodeMirror 6 secara dinamis dan reaktif berdasarkan status tema aktif maupun kustomisasi pengguna.
_Avoid_: Hardcoded component theme, Isolated chart styler, Ungoverned dialog tokens

**Adaptive Luminance Engine**:
Modul kalkulasi tingkat kecerahan latar belakang (`isDarkColor`) yang secara otomatis menurunkan tonalitas turunan (elevated surfaces, hairlines, muted text, wash layers, dan dialog scrim) agar kontras visual tetap proporsional baik pada skema ultra-dark maupun light-theme.
_Avoid_: Fixed dark transparency, Blinding light UI, Inverted illegible text

**App Theme**:
Skema visual yang mengatur antarmuka Desktop Shell luar grafik (bilah header, toolbar, dock, dialog, context menu, status bar, dan Pine Editor).
_Avoid_: Global skin, Full app theme only

**Chart Canvas Theme**:
Skema visual khusus lapisan kanvas grafik WebGL2 (warna badan lilin, wick, border, latar kanvas, garis kisi, crosshair, dan watermark pengenal).
_Avoid_: Candle skin, Chart-only CSS

**Chart Mode Preset Memory**:
Pasangan preferensi tema kanvas mandiri untuk mode gelap dan mode terang (`activeDarkChartPreset` dan `activeLightChartPreset`) yang menjaga kanvas grafik tetap beralih ke tema kustom/preset pilihannya masing-masing saat mode tampilan berubah, meskipun sinkronisasi tema aplikasi dan kanvas dimatikan.
_Avoid_: Single-slot chart preset, Overwritten canvas theme

**System Theme Bridge**:
Mekanisme sinkronisasi preferensi mode warna (Dark/Light) yang secara otomatis mendengarkan dan merespons perubahan skema warna sistem operasi pengguna.
_Avoid_: OS color watcher, Desktop dark mode hook

**User Theme Preset**:
Entitas konfigurasi tema kustom tersimpan yang dibuat pengguna melalui aksi "Save As", memiliki nama dan mode biner mandiri, serta dikelola berdampingan dengan preset bawaan.
_Avoid_: Custom skin slot, Unsaved palette

**Background Alert Engine**:
Subsistem pengawasan pasar di balik layar yang secara otomatis mendaftarkan instrumen bursa berstatus alert aktif ke siklus polling latar, menjamin sinyal harga tetap terpicu meskipun grafik instrumen tersebut sedang tidak dibuka. Pengecualian berlaku bagi `Crypto Macro Index` yang hanya dievaluasi saat grafiknya aktif dibuka.
_Avoid_: Inactive alert sleep, Active chart alert only

**In-Place Theme Color Editing**:
Kapabilitas modifikasi langsung skema warna palet 9 dimensi pada entitas User Theme Preset yang tersimpan tanpa mengharuskan pembuatan tema baru (Save As) dan penghapusan manual tema lama, dilengkapi mekanisme proteksi duplikasi (forking) jika diterapkan pada preset resmi bawaan.
_Avoid_: Save-as only workflow, Destructive built-in override

**Canvas Watermark Guard**:
Subsistem kontrol visibilitas tanda air simbol besar pada kanvas WebGL2 yang dapat diakses langsung dari Tab Tampilan dan Tab Grafik secara tersentralisasi, menjamin penonaktifan watermark berlangsung instan di seluruh sel aktif dan persisten di preferensi pengguna.
_Avoid_: Hidden chart watermark toggle, Hardcoded symbol watermark

**Workspace Auto-Save Guard**:
Mekanisme pelindung persistensi otomatis yang memvalidasi perubahan nilai struktural (deep/value equality) parameter workspace sebelum menjadwalkan transaksi penulisan ke SQLite, mengeliminasi disk churn dan spam log terminal yang dipicu oleh mutasi referensi array berkala.
_Avoid_: Blind effect auto-save, Reference-only change trigger

**Trade Plan Vault**:
Arsip persistensi lokal otomatis yang merekam setiap rencana perdagangan (`ParsedTradingPlan`) yang diterapkan beserta stempel waktu dan instrumennya tanpa memerlukan aksi simpan manual, memungkinkan proyeksi ulang (*re-plot*) rencana masa lalu hingga lilin harga terbaru untuk evaluasi lintas waktu.
_Avoid_: Ephemeral session plan, Manual plan bookmark, Unarchived trading plan

**Plan-Linked Auto-Alerts**:
Sekumpulan sinyal batas harga (`PriceAlert`) pada titik Entry, Stop Loss, dan seluruh jenjang Target Profit (TP1..TPn) yang dibuat otomatis sesuai bias arah posisi saat rencana perdagangan baru diterapkan, serta terikat siklus hidupnya (`planId`) agar otomatis ikut dibersihkan ketika rencana dihapus atau dibatalkan dari grafik.
_Avoid_: Orphan plan alerts, Manual level-by-level alert entry, Unlinked position alerts

**Dual-Entry Plan**:
Skema eksekusi rencana perdagangan berbasis batas ganda yang membagi entri menjadi dua tingkat terpisah: Entry 1 (Agresif / Proximal Edge POI dengan front-run buffer) dan Entry 2 (Moderat / 50% Consequent Encroachment / Mean Threshold / pasca-sapuan IDM), yang diproyeksikan sebagai zona arsiran rentang masuk (*Entry Zone*) transparan pada grafik.
_Avoid_: Single-point rigid entry, Manual dual limit drawing

**Blended Entry**:
Harga rata-rata tertimbang (*weighted average price*) dari kombinasi level Dual-Entry (`0.4×E1 + 0.6×E2`) yang berfungsi sebagai acuan tunggal deterministik kalkulasi risiko 1R dan rasio RRR multi-target, menjaga kompatibilitas penuh dengan sistem posisi bertingkat dan Trade Plan Vault.
_Avoid_: Unweighted average entry, Arbitrary multi-risk basis

**Trading Plan Lifecycle**:
Siklus hidup terpadu rencana perdagangan aktif sejak diterjemahkan menjadi proyeksi gambar bertingkat (Staged Position Boxes, Entry Zone, dan Context Zone), disinkronkan secara dua arah saat titik jangkar digeser di kanvas (termasuk pergeseran proporsional level Dual-Entry dan kalkulasi ulang R-multiple), diarsipkan ke Trade Plan Vault, hingga pembersihan otomatis Plan-Linked Auto-Alerts ketika rencana dibatalkan atau dihapus.
_Avoid_: Scattered plan glue, Drawing-only plan state, Orphaned plan mutation

**Dynamic Feeder Context**:
Mekanisme pengalihan bursa data feed aktif secara otomatis berdasarkan kelas aset dan namespace simbol yang sedang dibuka di kanvas grafik, menghilangkan kebutuhan konfigurasi provider manual oleh pengguna.
_Avoid_: Manual provider switch, Global static feed

**Symbol Aliasing Engine**:
Mekanisme translasi kueri pencarian ramah pengguna (seperti `XAUUSD`, `GOLD`, atau `NASDAQ`) ke simbol kanonikal bursa penyedia data (seperti `GC=F` atau `^IXIC`).
_Avoid_: Hardcoded search, Raw ticker requirement

**Candle Resampling**:
Mekanisme sintesis lilin timeframe tingkat tinggi (seperti 2H atau 4H) dari kumpulan lilin dasar tingkat rendah (seperti 1H) pada sisi klien ketika bursa sumber tidak menyediakan resolusi tersebut secara native.
_Avoid_: Missing timeframe error, Flat interval filler

**Pane Signature**:
Identitas deterministik untuk setiap sub-pane grafik (`'price'` untuk pane candlestick utama, `'study:empty'` untuk pane kosong, atau gabungan terurut judul indikator non-overlay seperti `'RSI|Stochastic'`), sehingga proporsi tinggi (`paneLayout`) tetap cocok meski urutan pane berubah akibat eksekusi worker Pine yang asinkron.
_Avoid_: Positional pane index only, Fragile weight array index

**Cell Snapshot**:
Rekaman konfigurasi lengkap per sel individu dalam tata letak grafik majemuk (`cells`), mencakup `symbol`, `timeframe`, `providerId`, `priceStyle`, `barSpacing`, `priceScaleState`, `paneLayout`, `nativeIndicators`, `indicators`, `visibleRange`, dan `rendererConfig` sel tanpa mencampurkan objek `drawings` internal engine Vela.
_Avoid_: Shared single-cell fallback, Raw Vela full-state overwrite

**Workspace State v2**:
Skema persistensi `SavedWorkspace` berversi (`schemaVersion: 2`) dengan migrasi backward-compatible otomatis dari v1 via `normalizeWorkspace`, yang menambahkan dukungan tata letak pane berbasis Pane Signature, konfigurasi/tinggi panel Volume native (`nativeIndicators`), state per-sel (`cells`, `trackSizes`, `activeCellIndex`), posisi scroll historis (`visibleRange`), geometri kartu tesis, serta status `drawingToolbar`.
_Avoid_: Flat v1 workspace JSON, Partial session config

**Exit Flush & Pending Override**:
Lapisan penyelamat data penutupan aplikasi (`beforeunload` dan Tauri `onCloseRequested`) yang memaksa pengiriman perubahan tertunda secara sinkron ke cadangan `localStorage` berstempel waktu sambil melakukan flush SQLite, lalu mengecek keutuhan timestamp cadangan saat startup berikutnya lewat `resolvePendingWorkspaceOverride`.
_Avoid_: Unflushed closing debounce, Silent close data loss

**Crypto Macro Index**:
Instrumen indeks agregat non-tradable yang merepresentasikan total kapitalisasi pasar atau persentase dominasi kolektif pasar kripto (`TOTAL`, `TOTAL2`, `TOTAL3`, `OTHERS`, `BTC.D`, `ETH.D`, dan `USDT.D`), dengan `TOTAL` sebagai simbol kanonikal untuk total kapitalisasi pasar keseluruhan.
_Avoid_: Crypto pair, Unique pair, TOTAL1, Tradable index

**Workspace-Scoped Drawings**:
Pengikatan kepemilikan layer coretan gambar teknikal kepada identitas workspace asal (`workspaceId`) selain bursa dan simbol instrumen, sehingga penghapusan atau duplikasi (*Save As*) workspace membersihkan atau menyalin gambar terkait secara utuh tanpa meninggalkan data yatim maupun menyentuh workspace bawaan.
_Avoid_: Global orphan shapes, Flat symbol-only drawing key, Unscoped workspace blob

**Bootstrap Hydration**:
Hidrasi serentak seluruh konfigurasi aplikasi, daftar provider pasar, preferensi antarmuka, dan referensi workspace aktif terakhir dari basis data lokal ke memori aplikasi pada fase awal startup agar komponen `trawangan` dapat membaca state secara sinkron tanpa race condition.
_Avoid_: Lazy localStorage peek, Top-level side-effect read

**UiPreferenceKey**:
Taksonomi kunci tertutup untuk preferensi ergonomi antarmuka pengguna `trawangan` (status lipat rel kiri, kondisi `Right Dock Rail`, lebar panel, memori alat gambar, indikator favorit, dan riwayat pencarian simbol) yang disatukan penyimpanannya di basis data lokal.
_Avoid_: Scattered localStorage keys, Unbounded preference string

**DrawingScope**:
Identitas cakupan terstruktur untuk lapisan coretan gambar pada kanvas `trawangan` yang mengikat workspace, bursa penyedia data, simbol instrumen, dan timeframe tanpa merangkai kunci penyimpanan secara manual.
_Avoid_: Raw drawing key string, Unscoped symbol key, Timeframe-only drawing key

**Neo-Quant Tonal Shell**:
Bahasa visual antarmuka desktop `trawangan` yang memisahkan modul kerja secara murni melalui kontras blok permukaan tonal dan celah presisi tanpa garis batas keras di setiap komponen, dipadukan dengan sudut modern tegas dan penanda aktif bilah aksen kiri.
_Avoid_: Box-in-box borders, 1px hairline everywhere, Retro wireframe UI, Heavy glassmorphism shell

**Upstream Attribution Ledger**:
Registri terpusat dan terketik (`src/lib/constants/attributions.ts`) yang mencatat seluruh engine inti, pustaka open-source, kurator aset visual, tipografi terbuka, serta sumber data publik yang digunakan oleh `trawangan` beserta lisensi dan tautan proyek aslinya untuk ditampilkan secara konsisten di menu Tentang Aplikasi, berkas `NOTICE`, dokumentasi README, dan landing page.
_Avoid_: Hardcoded scattered credits, Unattributed third-party assets, Hidden upstream notices

**Local MCP Bridge**:
Subsistem Model Context Protocol lokal yang bersifat *opt-in* (bawaan nonaktif), memadukan server loopback Streamable HTTP tertanam dan binari proxy `stdio` ringan agar agen AI eksternal dapat membaca konteks charting tanpa menyentuh `Opt-In Execution Bridge` maupun bridge browser eksternal.
_Avoid_: Always-on AI bridge, Shared TV bridge port, Auto-trading MCP

**MCP Live State Mirror**:
Mekanisme sinkronisasi state ter-throttle dan jembatan *request-reply* yang memproyeksikan konteks grafik aktif, indikator, strategi, telemetri derivatif, serta rencana perdagangan dari frontend ke inti Rust untuk dikonsumsi secara aman oleh agen AI.
_Avoid_: Direct SQLite-only live state, Unthrottled tick stream

**MCP Mutation Gate**:
Sakelar *opt-in* independen pada `Local MCP Bridge` (nonaktif secara bawaan meskipun akses baca MCP telah menyala) yang mengizinkan agen AI melakukan mutasi ruang kerja analitis secara otonom—navigasi grafik, pengelolaan indikator, coretan kanvas, rencana perdagangan, dan pengingat harga—sambil tetap mempertahankan pemisahan mutlak dari `Opt-In Execution Bridge`.
_Avoid_: Read-only toggle reuse, Auto-trading switch, Broker order permission

**MCP-Authored Annotation**:
Varian **AI-Authored Annotation** yang dibuat oleh agen AI eksternal melalui `Local MCP Bridge` dan ditandai secara eksplisit kepemilikannya (`source: 'mcp'` atau penanda `[MCP]`), sehingga dapat dibatalkan lewat Undo, dibersihkan terpisah dari anotasi `Rembug`, serta diisolasi agar tidak menimpa karya manual trader.
_Avoid_: Unattributed AI drawings, Overwritable manual annotations, Silent vault mutation

**AI-Authored Annotation**:
Kategori payung untuk coretan kanvas grafik, rencana perdagangan aktif, dan pengingat harga yang dihasilkan oleh AI—baik melalui `Local MCP Bridge` maupun `Rembug`—dengan penanda asal eksplisit per sumber agar dapat dibersihkan terpisah maupun serentak tanpa pernah menimpa karya manual trader.
_Avoid_: Unattributed AI drawings, Mixed untagged AI shapes, Overwritable manual annotations

**Rembug**:
Ruang diskusi analisis teknikal, Pine Script, dan tinjauan rencana perdagangan bawaan di dalam `Right Dock Rail` `trawangan` yang terhubung bebas (*Bring Your Own Model / Bring Your Own Key*) ke provider LLM lokal maupun cloud tanpa server perantara dan terpisah mutlak dari `Opt-In Execution Bridge`.
_Avoid_: AI Assistant, Copilot, TrawanganGPT, Oracle AI, Floating chat widget

**Rembug Persona**:
Profil karakter dan lensa analitis bawaan maupun kustom di dalam `Rembug`—dengan `Kresna` sebagai penasihat default yang mencerminkan etika kusir non-eksekutor—untuk mengarahkan gaya diskusi dan sudut pandang evaluasi tanpa melampaui batas izin mutasi.
_Avoid_: Raw unnamed system prompt, Signal bot persona, Auto-trader advisor

**Rembug Mutation Policy**:
Tingkat izin mutasi ruang kerja khusus `Rembug` (`Read-Only`, `Ask Before Mutate` sebagai bawaan, atau `Autonomous`) yang berdiri sepenuhnya independen dari `MCP Mutation Gate` milik `Local MCP Bridge` dan tetap melarang total eksekusi order broker.
_Avoid_: Shared MCP mutation switch, Auto-trading permission, Silent canvas overwrite

**Rembug Slash Command**:
Perintah alur kerja terstruktur satu kali di dalam composer `Rembug` (8 perintah bawaan seperti `/analyze` dan `/visual-audit` plus perintah kustom buatan pengguna) yang memandu struktur tugas dan pemanggilan tool tanpa mengganti `Rembug Persona` aktif.
_Avoid_: Persona override, Hardcoded chat macro, Unscoped raw prompt paste

**Synthetic Formula Chart**:
Grafik candlestick atau garis sintetis yang dihitung secara lokal dari persamaan matematika antar-simbol lintas bursa (`+`, `-`, `*`, `/`, `^`, `( )`) di bawah namespace `formula:<expr>`, bersifat *read-only* terhadap `Opt-In Execution Bridge`.
_Avoid_: Custom ticker alias, Simulated broker instrument, AI-generated chart

**Formula Expression Engine**:
Parser AST deterministik tanpa LLM (`formulaExpressionEngine.ts`) yang memvalidasi, mendisambiguasi operator `/`, menegakkan batas keamanan (maksimal 6 leg & kedalaman AST 16), serta menormalkan persamaan simbol menjadi identitas kanonik `formula:<expr>`.
_Avoid_: Eval script parser, Loose regex math splitter

**Cross-Market Carry-Forward Alignment**:
Mekanisme penyelarasan timestamp lintas kelas aset yang membawa harga penutupan terakhir (*forward-fill*) dari instrumen jam bursa (TradFi) saat pasar libur agar grafik rasio terhadap kripto 24/7 tetap kontinu tanpa `NaN`.
_Avoid_: Inner-join timestamp drop, Zero-fill market close

**Bitunix CFD Provider**:
Penyedia data pasar terpisah (`bitunix-cfd`) untuk instrumen TradFi CFD Bitunix (Forex Major/Minor/Exotic, Logam Mulia, Indeks Global, dan Komoditas) yang terisolasi dari **Bitunix Futures** (`.P`) dan **Bitunix Spot** agar penamaan simbol, sifat OHLC tanpa volume, sesi pasar non-24/7, dan coretan kanvas tidak saling bertabrakan.
_Avoid_: Bitunix Spot CFD, Merged Bitunix CFD, Bitunix TradFi Perp

**CFD Price Side**:
Pilihan sisi kuotasi harga (`bid` atau `ask`) pada instrumen **Bitunix CFD Provider** yang menentukan seri candlestick aktif pada grafik serta menjadi sumber perhitungan selisih harga langsung (*spread*) di antarmuka header.
_Avoid_: Mid price CFD, Last price CFD, Spread-adjusted candle

**Exchange Session Hours**:
Jadwal jam operasional buka-tutup bursa saham fisik (seperti TSE, LSE, NYSE, IDX, dan ASX) berdasarkan hari kerja lokal masing-masing bursa, di mana akhir pekan selalu berstatus tutup.
_Avoid_: QT Session, Algorithmic Quarter, 24/7 Cycle

**QT Cycle Clock**:
Penunjuk waktu siklus fraktal Quarterly Theory 7 lapis (`Yearly`, `Quarterly`, `Monthly`, `Weekly`, `Daily`, `90m`, dan `Micro 22.5m`) beserta milestone algoritmik berbasis zona waktu New York (`America/New_York`, DST-aware) yang bersifat murni waktu (*time-only*) dan terintegrasi di bilah status secara terpisah secara konsep dari **Exchange Session Hours**.
_Avoid_: Stock Market Hours, Price-Coupled QT Widget, SMC Prompt Timer, AMDX Auto-Labeler






