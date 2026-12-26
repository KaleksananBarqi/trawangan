<p align="center">
  <img src="static/banner.png" alt="trawangan banner" width="100%">
</p>

<p align="center">
  <strong>🌐 Pilih Bahasa / Language:</strong>
  &nbsp;<a href="README.md">🇬🇧 English (Default)</a>&nbsp; ·
  &nbsp;🇮🇩 <strong>Bahasa Indonesia</strong>&nbsp; ·
  &nbsp;<a href="README.jv.md">🔥 Basa Jawa Arekan</a>
</p>

# ꦠꦿꦮꦔꦤ꧀ · trawangan

> **Terminal Charting Desktop Multi-Aset & Kripto: Zero Paywall Selamanya**  
> Dibangun di atas **Tauri v2 (Rust Core)**, **Svelte 5 (Runes)**, **LuxAlgo Vela (WebGL2 Engine 120 FPS)**, dan **PineTS v6**.

<p align="center">
  <a href="https://github.com/KaleksananBarqi/trawangan/releases/latest"><img src="https://img.shields.io/github/v/release/KaleksananBarqi/trawangan?color=FF69B4&label=Latest%20Release&style=flat-square&logo=github&logoColor=white" alt="Latest Release"></a>
  <a href="https://v2.tauri.app/"><img src="https://img.shields.io/badge/Tauri-v2.0-24C8D8?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2"></a>
  <a href="https://www.rust-lang.org/"><img src="https://img.shields.io/badge/Rust-Core-dea584?style=flat-square&logo=rust&logoColor=white" alt="Rust Core"></a>
  <a href="https://svelte.dev/"><img src="https://img.shields.io/badge/Svelte-5_Runes-FF3E00?style=flat-square&logo=svelte&logoColor=white" alt="Svelte 5"></a>
  <a href="https://www.khronos.org/webgl/"><img src="https://img.shields.io/badge/WebGL2-120_FPS-990000?style=flat-square&logo=webgl&logoColor=white" alt="WebGL2"></a>
  <img src="https://img.shields.io/badge/Price-Zero_Paywall-brightgreen?style=flat-square" alt="Zero Paywall">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0_%2B_NOTICE-blue?style=flat-square" alt="Apache 2.0 License"></a>
</p>

<p align="center">
  <strong>Landing Page Resmi:</strong> <a href="https://kaleksananbarqi.github.io/trawangan/">https://kaleksananbarqi.github.io/trawangan/</a>
</p>

---

## Filosofi & Ruang Lingkup Produk

Nama **trawangan** berasal dari kosakata Jawa *penerawangan* (ꦠꦿꦮꦔꦤ꧀), yaitu ketajaman melihat menembus kabut ilusi dan kesimpangsiuran situasi pasar.

Di tengah platform charting komersial yang membatasi jumlah indikator, layout multi-chart, dan skrip di balik biaya langganan bulanan, **trawangan** mengembalikan kendali penuh meja analisis ke tangan penggunanya. Seluruh grafik, indikator, daftar pantau, skrip Pine v6, hingga arsip rencana trading berjalan secara lokal tanpa paywall untuk pasar kripto, indeks makro kripto, saham Indonesia (IDX), komoditas logam mulia USD, dan indeks AS.

> [!IMPORTANT]
> **Charting Murni secara Bawaan + Opt-In Execution Bridge (`ADR-0031`):**  
> Secara default, `trawangan` berjalan 100% murni untuk analisis grafik tanpa tombol Buy/Sell agar Anda terhindar dari klik impulsif. Namun bagi trader yang menginginkan eksekusi langsung, tersedia **Opt-In Execution Bridge (100% Opsional, Default OFF)** menuju **1. Binance**, **2. Bitunix**, dan **3. Broker CFD / MetaTrader 5 (MT5)** setelah melewati gerbang konfigurasi keamanan 3 langkah. Eksekusi order dipisahkan secara tegas dari Trade Plan dan wajib diinput **manual** di tab **Order**.

---

## Komparasi Fitur: Zero-Paywall Parity

| Fitur / Kapabilitas | `trawangan` (Desktop Native) | Platform Komersial Gratis |
| :--- | :---: | :---: |
| **Indikator Simultan** | **Tanpa batas di satu kanvas** | Dibatasi (umumnya 2 - 3 indikator) |
| **Alat Gambar Teknikal** | **76 varian lengkap + Gesture Inking multi-pane** | Sebagian dikunci di paket berbayar |
| **Gesture Drawing Engine** | **Draw by Holding (`Shift+D` / `~`) & Scribble Erase** | Tidak tersedia |
| **Multi-Chart Grid Layout** | **Bebas penuh (1, 2, 2H, 4 sel) + kloning `Save As`** | Multi-chart dikunci di langganan bulanan |
| **Manajemen Trading Plan** | **Tab `Plan` (`Preview` \| `Form` \| `Teks` \| `Riwayat`), Dual-Entry & Edit In-Place** | Wajib tarik kotak & hitung R manual |
| **Docked Thesis Preview** | **Terintegrasi rapi di sub-tab `Preview` (Kanvas bebas halangan)** | Tidak tersedia |
| **Opt-In Execution Bridge** | **Opsional (Default OFF): Binance, Bitunix & Local MT5 CFD + Tutorial Lengkap** | Terikat broker afiliasi tertentu |
| **Local MCP Bridge (AI Agent)** | **27 Tool, 13 Resource, 8 Prompt, Push SSE, Snapshot + Otonom Kanvas (`Default OFF`)** | Tidak ada MCP lokal / fitur berbayar |
| **`Rembug` (AI Chat In-App)** | **BYOM/BYOK (Ollama, LM Studio, OpenAI, Anthropic, Gemini, Custom), 5 Persona, Vision, Slash Workflows, `Ask Before Mutate`** | Biaya add-on AI / terkunci satu vendor |
| **Tutorial Start-Up & Multi-Bahasa** | **Interactive Spotlight Tour + 3 Bahasa (`Jawa Arekan Default`, `ID`, `EN`)** | Statis |
| **Eksekusi Pine Script v6** | **CodeMirror 6 IDE + Web Worker PineTS lokal** | Dibatasi antrean & kompilasi server |
| **Ekspor Tangkapan Layar** | **Ultra HD 2x - 6x + Dedicated Thesis Side Panel** | Resolusi standar 1x |
| **Sistem Tema & Kontras** | **37 preset resmi (31 tema Jawa + Warta Abang) & Studio 9D** | Pilihan tema terbatas |
| **Cakupan Pasar & Makro** | **Binance, Indodax IDR, Bitunix, Hyperliquid, Coinbase, Yahoo Finance (IDX, COMEX, US), & Makro (`TOTAL` 1-3, `OTHERS`, `BTC.D`)** | Data tambahan sering berbayar |
| **Konsumsi Memori (RAM)** | **Ringan ~30 - 50 MB (Native Rust)** | 500 MB - 1.5 GB (Electron / Browser) |
| **Biaya & Lisensi** | **Rp 0 / \$0 Selamanya (Apache 2.0 + Wajib Kredit `NOTICE`)** | \$14.95 - \$59.95 / bulan |

---

## Kapabilitas Utama

### 1. Docked Thesis Preview di Tab `Plan` & Dual-Entry (`ADR-0014` - `ADR-0032`)
Kartu tesis tidak lagi melayang menutupi candlestick di kanvas grafik. Seluruh pembacaan tesis kini menyatu rapi di sub-tab **`Preview`** pada tab **`Plan`** di dock kanan (`Preview | Form | Teks | Riwayat`), lengkap dengan lencana epistemik (`[FAKTA]`, `[INFERENSI]`, `[SPEKULASI]`), bobot **Dual-Entry (`E1` & `E2` + `Blended Entry`)**, **POI Context Zones**, dan jarak harga pasar live. Saat mengekspor gambar via `Ctrl+Shift+S`, tesis dirender berdampingan melalui **Dedicated Thesis Side Panel**.

### 2. Opt-In Execution Bridge: Binance, Bitunix, & Broker CFD MT5 (`ADR-0031`)
Secara bawaan nonaktif total (*zero UI footprint*). Saat diaktifkan melalui **Pengaturan → Broker & Eksekusi**:
- Dilengkapi **Gerbang Persetujuan Risiko**, penyimpanan kredensial terenkripsi lokal di SQLite Rust Core, serta **Tutorial Setup Lengkap Langkah-demi-Langkah** di dalam aplikasi.
- Mendukung **Binance** (Spot & USDⓈ-M Futures via `HMAC-SHA256`), **Bitunix** (Perpetual OpenAPI via `SHA256`), dan **Broker CFD / MetaTrader 5** melalui generator 1-klik **`TrawanganMT5Bridge.mq5`** yang berjalan 100% gratis dan lokal di `127.0.0.1:15555`.
- Menampilkan tab **`Order` (`Manual Order Ticket`)** di dock kanan yang **dipisahkan secara tegas dari Trade Plan** sehingga seluruh order wajib diinput dan dikonfirmasi manual oleh pengguna.

### 3. Startup Spotlight Tour & Lokalisasi 3 Bahasa (`jv` Default, `id`, `en`)
Tur interaktif 6 langkah menyambut pengguna saat peluncuran pertama (dan dapat diputar ulang kapan saja dari tombol **Tutorial** di Header), disertai dukungan tiga bahasa reaktif: **Basa Jawa Ngoko Arekan (Default)**, **Bahasa Indonesia**, dan **English**.

### 4. Local MCP Bridge: Integrasi AI Agent Lokal (`ADR-0034`)
Hubungkan **Claude Desktop**, **Cursor**, atau klien **Model Context Protocol (MCP)** lokal lainnya langsung ke terminal `trawangan` tanpa paywall:
- **Transport Hibrida Aman (`Default OFF`):** Endpoint **Streamable HTTP** loopback eksklusif `127.0.0.1:47840/mcp` (mendukung `2026-07-28` & `2025-11-25`) dengan penolakan `Origin` browser (`403`) & **Bearer Token 256-bit** (`401`), dilengkapi biner proxy ringan **`trawangan-mcp`** (`stdio`).
- **Konteks Lengkap & Real-Time:** 16 *Read-Only Tools*, 13 *Resources*, 8 *Prompts*, *push subscription* `subscriptions/listen` (ter-*coalesce* 500 ms), **OHLCV Multi-Timeframe**, validasi *dry-run* **Pine Script v6**, dan **Clean Vision Snapshot** PNG (tanpa watermark profil secara default).
- **Mode Mutasi Otonom Opt-In (`allowMutations`, Default OFF):** Sakelar terpisah yang mengizinkan agen menavigasi simbol/timeframe/viewport, mengelola indikator, menggambar hingga 20 coretan kanvas dalam 1 transaksi Undo (`source: 'mcp'`), menyusun & memproyeksikan **Trade Plan** (`saveToVault: false` default), serta membuat **Price Alert** (`[MCP]`, maks. 10 aktif). Karya manual trader tetap dilindungi dan eksekusi order broker **diblokir mutlak (`ADR-0031`)**.
- **Panduan Koneksi Cepat:**
  1. Buka **Pengaturan → Local MCP**, aktifkan **Server MCP Lokal** (dan aktifkan **Izinkan Mutasi** secara terpisah hanya jika ingin AI menggambar dan memplot Trade Plan).
  2. Gunakan tombol **Salin Config Claude Desktop (`stdio`)** atau **Salin Config Streamable HTTP** lalu tempel ke konfigurasi klien MCP Anda.
  3. Klik **Self-Test (`server/discover`)** untuk memverifikasi endpoint dan pantau panggilan secara langsung pada panel *Aktivitas MCP Terbaru*.

### 5. `Rembug`: AI Chat In-App & Custom LLM Hub (`ADR-0035`)
Pasangan internal dari Local MCP Bridge: diskusikan chart langsung dari dock kanan **`Rembug`** memakai model atau API key pilihan Anda sendiri (**BYOM / BYOK**), tanpa server perantara dan tanpa telemetri:
- **3 Protokol Native & 10 Preset 1-Klik:** Dukung model lokal (**Ollama**, **LM Studio**, **llama.cpp**, lencana `LOCAL`) maupun cloud (**OpenRouter**, **DeepSeek**, **Groq**, **OpenAI**, **Anthropic Messages** dengan *Prompt Caching* otomatis, **Google Gemini Native**, serta URL kustom). API key tidak pernah keluar ke JavaScript dan dienkripsi lokal memakai **ChaCha20-Poly1305 AEAD**.
- **5 Persona Ortogonal & 8 `/slash` Command Bawaan:** Ganti model di tengah thread tanpa mengubah karakter persona (`Kresna` default, `Titen`, `Bedah`, `Cangkruk`, `Bagong`, plus *fork* kustom). Gunakan `/analyze`, `/review-plan`, `/audit-strategy`, `/macro-risk`, `/review-pine`, `/visual-audit` (otomatis melampirkan snapshot chart *clean*), `/annotate`, `/build-plan`, atau buat `/slash` command buatan sendiri.
- **Vision Privat & Mutasi Kanvas Terkendali:** Lampirkan snapshot chart bersih atau unggah/paste gambar (maks. 3 gambar per pesan, thumbnail lokal `< 25 KB` di luar SQLite). **`Rembug Mutation Policy`** independen (`Read-Only`, `Ask Before Mutate` dengan checkbox batch inline, `Autonomous`) memisahkan coretan `[Rembug]` dari karya manual maupun `[MCP]`, dengan blokir mutlak eksekusi order broker (`ADR-0031`).
- **Kartu Aksi Aman, Penjaga Konteks & Ekspor Markdown:** Pratinjau setup ke **Docked Thesis Preview**, buka kode Pine sebagai draf aman tanpa menimpa skrip aktif, cari riwayat lintas judul & pesan, ekspor/salin thread ke Markdown ramah Obsidian, pantau metrik token & *cache hit* (`in / out / cache %`), serta jaga model lokal 8K-16K lewat **Compact Tool Schema** dan **Context Budget Guard** otomatis.

---

## Galeri Tampilan Antarmuka (8 Permukaan Kerja)

### 1. Terminal Charting Utama & WebGL2 Vela Engine
<p align="center">
  <img src="docs/assets/screenshots/home.png" alt="Terminal charting utama trawangan" width="95%">
</p>

### 2. Panel Watchlist Lintas Bursa & Multi-Watchlist
<p align="center">
  <img src="docs/assets/screenshots/watchlist.png" alt="Panel Watchlist lintas bursa" width="95%">
</p>

### 3. Tab Trade Plan, Dual-Entry & Proyeksi Multi-Target
<p align="center">
  <img src="docs/assets/screenshots/trade-plan.png" alt="Tab Trade Plan dan proyeksi multi-target" width="95%">
</p>

### 4. Gesture Engine: Draw by Holding (`Shift+D` / `~`) & Scribble Erase
<p align="center">
  <img src="docs/assets/screenshots/gesture-draw.png" alt="Gesture Draw by Holding" width="95%">
</p>

### 5. Side-by-Side Pine Script v6 IDE (CodeMirror 6 + Web Worker)
<p align="center">
  <img src="docs/assets/screenshots/ide-editor.png" alt="Side-by-Side Pine Script v6 IDE" width="95%">
</p>

### 6. Manajemen Price Alert, Draggable Line, Background Engine & Cloud Relay 24/7 (Telegram)
<p align="center">
  <img src="docs/assets/screenshots/alert.png" alt="Manajemen Price Alert" width="95%">
</p>

- **Anti False Trigger & Isolasi Bursa:** Kondisi crossing (`crossing`, `crossing_up`, `crossing_down`, `above`, `below`) wajib memiliki minimal 1 *baseline tick* sebelum terpicu, terisolasi penuh per `providerId:symbol` (migrasi SQLite v9), dan otomatis jeda saat garis alert sedang digeser di kanvas.
- **Cloud Alert Relay 24/7 Opsional (Cloudflare Workers Gratis + Telegram):** Sinkronkan Price Alert horizontal aktif ke Cloudflare Worker mandiri milik Anda (Cron 1 menit + `ALERTS_KV`) agar notifikasi tetap masuk ke Telegram HP **meskipun laptop dimatikan**. Kode Worker siap tempel tersedia lewat tombol **`Salin Kode Worker (.js)`** langsung di `Pengaturan → Umum` — tanpa perlu buka repo! Ikuti [Panduan Pemula Klik-per-Klik](docs/guides/cloud-alert-relay-telegram.md).

### 7. Pengaturan Terminal, Bahasa, Audio Chime & Broker Bridge
<p align="center">
  <img src="docs/assets/screenshots/setting.png" alt="Modal Pengaturan Terminal" width="95%">
</p>

### 8. Dual-Theme Decoupling & 37 Preset Tema Resmi
<p align="center">
  <img src="docs/assets/screenshots/tema.png" alt="Galeri 37 Preset Tema" width="95%">
</p>

---

## Panduan Instalasi untuk Pengguna Umum (Pemula)

`trawangan` adalah **aplikasi desktop native lokal yang 100% gratis (Zero-Paywall)**, bukan aplikasi web yang membutuhkan VPS, hosting, atau konfigurasi database terpisah. Cukup unduh installer resmi dari [GitHub Releases](https://github.com/KaleksananBarqi/trawangan/releases/latest) atau melalui [Landing Page Resmi](https://kaleksananbarqi.github.io/trawangan/):

- **Windows:** Unduh berkas `.exe` (NSIS installer) atau `.msi`, klik dua kali, lalu ikuti langkah instalasi standar.
- **macOS (Apple Silicon / seri M · Rekomendasi via Homebrew, tanpa `xattr` manual):**
  Buka **Terminal** (`Command + Space`, ketik `Terminal`, lalu tekan `Enter`), kemudian jalankan perintah satu baris berikut:
  ```bash
  brew install --cask KaleksananBarqi/tap/trawangan
  ```
  - *Belum punya Homebrew?* Pasang terlebih dahulu dari [brew.sh](https://brew.sh), lalu jalankan ulang perintah di atas.
  - *Pembaruan & hapus aplikasi:* `brew upgrade --cask trawangan` · `brew uninstall --cask trawangan`
  - *Opsi manual (cadangan):* Unduh berkas `.dmg` (`aarch64.dmg`), buka berkas tersebut, lalu seret ikon `trawangan` ke folder `Applications`. Jika muncul peringatan *"damaged"* karena belum masuk Mac App Store, ikuti panduan pada **FAQ #4** di bawah.
- **Linux:** Unduh `.AppImage` (beri izin eksekusi `chmod +x` lalu jalankan), `.deb` (Ubuntu/Debian), `.rpm` (Fedora/RHEL), atau `.pkg.tar.zst` (Arch Linux).

---

## Pertanyaan Umum (FAQ)

<details>
<summary><strong>1. Apakah skrip indikator Pine Script dari TradingView bisa langsung dipakai atau diedit di trawangan?</strong></summary>

`trawangan` menjalankan Pine Script v6 (dan sebagian besar konvensi v5) secara lokal di dalam **Dedicated Web Worker** menggunakan engine **PineTS**, bukan server cloud TradingView.
- Indikator standar dan skrip komunitas terbuka (`ta.sma`, `ta.ema`, `ta.rsi`, `ta.vwap`, `plot`, `fill`, `input`, `request.security`, serta strategi backtest dasar) dapat langsung dipasang maupun disunting di Side-by-Side Pine IDE (`Alt+E`).
- Skrip *invite-only*/tertutup atau fungsi eksklusif cloud TradingView tertentu mungkin memerlukan penyesuaian sintaks agar kompatibel dengan runtime PineTS.
- Selain skrip kustom, tersedia **76 indikator native WebGL2** bawaan yang langsung berjalan di GPU tanpa perlu menulis kode.
</details>

<details>
<summary><strong>2. Dari mana sumber data feed diambil, apakah real-time atau delay, dan bagaimana batas load bar serta riwayatnya?</strong></summary>

- **Bursa Kripto (Binance, Indodax IDR, Bitunix, Hyperliquid, Coinbase):** Terhubung langsung ke API REST & WebSocket publik bursa (**Real-Time**).
- **Saham IDX (`.JK`), Komoditas COMEX (`GC=F`), & Indeks AS (`^IXIC`, `^NDX`, `NQ=F`):** Mengambil feed publik Yahoo Finance (**Delayed 15 Menit**, ditandai label jujur `DELAYED 15M`).
- **Indeks Makro Kripto (`TOTAL`, `TOTAL2`, `TOTAL3`, `OTHERS`, `BTC.D`, `ETH.D`, `USDT.D`):** Dihitung dari basket sintetis lokal dan hanya aktif saat grafiknya dibuka.
- **Batas Maksimal Load Bar & Riwayat:** Permintaan awal memuat ~500 bar per batch dan mendukung penarikan data historis ke belakang secara bertahap saat grafik digeser, mengikuti batas histori publik tiap penyedia data. Untuk Yahoo Finance, rentang historis yang ditarik meliputi `1m` = 7 hari, `2m`/`5m`/`15m`/`30m` = 60 hari, `1h`/`2h`/`4h` = 730 hari, `1d` = 5-10 tahun, dan `1wk`/`1mo` = maksimal. Seluruh data yang sudah dimuat di-cache secara terkompresi di database **SQLite** lokal agar tetap dapat diakses secara cepat dan *offline*.
</details>

<details>
<summary><strong>3. Mengapa trawangan tidak memakai hosting berbayar dan database cloud terpusat?</strong></summary>

Berdasarkan [ADR-0003](docs/adr/0003-core-architecture-and-lightweight-guardrails.md) (*Direct-to-Exchange, Zero Middleware*) dan [ADR-0025](docs/adr/0025-normalized-sqlite-persistence-and-typed-seam.md), `trawangan` dirancang **100% local-first** menggunakan SQLite tertanam di perangkat pengguna agar:
- Prinsip **Zero-Paywall Parity** tetap terjaga (gratis selamanya tanpa biaya operasional server bulanan).
- Privasi dan keamanan mutlak: API key eksekusi, watchlist, serta Trade Plan Vault tersimpan lokal dan tidak pernah dikirim ke server perantara.
- Aplikasi tetap bebas dari *single point of failure* server pusat. Bila di masa depan ada wacana layanan tambahan berbasis cloud, sifatnya harus tetap **opsional** tanpa mengubah mode lokal gratis.
</details>

<details>
<summary><strong>4. Bagaimana cara memasang trawangan di macOS agar bebas peringatan "is damaged and can't be opened"?</strong></summary>

Karena `trawangan` didistribusikan gratis secara *open-source* di luar Mac App Store (belum melalui *notarization* Apple Developer berbayar), macOS otomatis memberi atribut karantina (`com.apple.quarantine`) pada berkas `.dmg` atau `.app` hasil unduhan peramban.

**Cara paling praktis (Rekomendasi): Pasang melalui Homebrew**

Tap resmi `KaleksananBarqi/homebrew-tap` secara otomatis membersihkan atribut karantina setelah instalasi selesai (`postflight`), sehingga Anda **tidak perlu lagi mengetik `xattr` secara manual**:

1. Buka **Terminal** (`Command + Space`, ketik `Terminal`, lalu tekan `Enter`). *(Jika belum memasang Homebrew, instal terlebih dahulu lewat [brew.sh](https://brew.sh).)*
2. Jalankan perintah berikut:
   ```bash
   brew install --cask KaleksananBarqi/tap/trawangan
   ```
3. Untuk memperbarui ke versi terbaru jalankan `brew upgrade --cask trawangan`, dan untuk menghapus aplikasi jalankan `brew uninstall --cask trawangan`.

---

**Cara cadangan (jika sudah mengunduh berkas `.dmg` secara manual):**

**Opsi A (Cepat: setelah `trawangan` diseret ke folder `Applications`):**
1. Buka **Terminal** (tekan `Command + Space`, ketik `Terminal`, lalu tekan `Enter`).
2. Jalankan perintah berikut:
   ```bash
   xattr -cr /Applications/trawangan.app
   ```
   *(Alternatif spesifik karantina: `xattr -d com.apple.quarantine /Applications/trawangan.app`)*
3. Buka `trawangan` seperti biasa dari folder `Applications`.

**Opsi B (Drag & Drop: berlaku untuk berkas `.dmg` maupun `.app` di folder mana pun):**
1. Buka **Terminal** (`Command + Space`, ketik `Terminal`, tekan `Enter`).
2. Ketik perintah berikut dengan **spasi di akhir**, tetapi **jangan tekan Enter dulu**:
   ```bash
   xattr -cr 
   ```
   *(Jika muncul galat izin / permission error, gunakan `sudo xattr -rd com.apple.quarantine `)*
3. Seret (*drag & drop*) berkas `.dmg` atau ikon `trawangan.app` dari folder `Applications` langsung ke jendela Terminal agar path terisi otomatis.
4. Tekan `Enter` (ketik password Mac jika diminta saat memakai `sudo`; karakter password memang tidak tampil di layar).
5. Klik dua kali berkas `.dmg` atau aplikasi `trawangan` untuk membukanya secara normal.

> **Catatan keamanan:** Perintah `xattr` (termasuk mekanisme `postflight` pada Cask Homebrew resmi kami) hanya menghapus atribut karantina pada berkas `trawangan.app` dan tidak mematikan fitur keamanan Gatekeeper macOS secara global.
</details>

---

## Pengembangan Lokal & Build

```bash
git clone https://github.com/KaleksananBarqi/trawangan.git
cd trawangan
npm ci
npm run tauri dev
```

Untuk membangun paket rilis installer native:
```bash
npm run tauri build
```

*(Catatan Arsitektur Mobile: Kelayakan kompilasi iOS & Android menggunakan Tauri v2 Mobile + Adaptive Touch Shell terdokumentasi di [ADR-0030](docs/adr/0030-tauri-v2-mobile-readiness-and-adaptive-touch-shell.md)).*

---

## Kredit, Atribusi Engine, Pustaka & Aset Open-Source

`trawangan` dibangun di atas ekosistem perangkat lunak bebas, kurator aset visual terbuka, penyedia huruf sumber terbuka, dan umpan data publik berikut ini. Aturan tata kelola atribusi proyek ini didokumentasikan pada [ADR-0033](docs/adr/0033-upstream-engine-and-asset-attribution-governance.md):

### 1. Engine Inti, Scripting & Runtime Native
| Komponen / Paket | Pembuat / Pengelola | Lisensi | Peran di `trawangan` |
| :--- | :--- | :---: | :--- |
| **[Vela](https://velacharts.dev)** (`@luxalgo/vela`) | **LuxAlgo** ([GitHub](https://github.com/luxalgo/vela)) | `Apache-2.0 + NOTICE` | Engine kanvas charting WebGL2 120 FPS, workspace multi-chart, alat gambar teknikal, dan overlay native |
| **[PineTS](https://github.com/LuxAlgo/PineTS)** (`pinets`, `@luxalgo/vela-pinets`) | **LuxAlgo** ([Vela-PineTS](https://github.com/LuxAlgo/Vela-pinets)) | `AGPL-3.0-only` | Transpiler AST dan runtime Pine Script v6 yang berjalan terisolasi di dalam Web Worker lokal |
| **[Acorn](https://github.com/acornjs/acorn)** & **[Astring](https://github.com/davidbonnet/astring)** | Marijn Haverbeke, Ingvar Stepanyan, David Bonnet | `MIT` | Parser AST JavaScript, walker, dan generator kode pendukung transpiler PineTS |
| **[Tauri v2](https://v2.tauri.app/)** & Official Plugins | The Tauri Programme (Commons Conservancy) | `Apache-2.0 / MIT` | Host aplikasi desktop native lintas OS ultra-ringan (~45 MB RAM) tanpa overhead Electron |
| **[Rust Core](https://www.rust-lang.org/)** & Crates (`tokio`, `reqwest`, `serde`, `sha2`, `chrono`, `rfd`) | The Rust Project Developers & Crate Authors | `MIT / Apache-2.0` | Runtime asinkron, komunikasi HTTP/WebSocket langsung, penandatanganan HMAC/SHA256, dialog file OS |
| **[SQLite](https://sqlite.org/)** & **[Rusqlite](https://github.com/rusqlite/rusqlite)** | D. Richard Hipp & Rusqlite Developers | `Public Domain / MIT` | Database lokal 100% offline untuk cache candle historis, workspace, dan Trade Plan Vault |
| **[Svelte 5](https://svelte.dev/)**, **[SvelteKit](https://svelte.dev/docs/kit)** & **[Vite](https://vite.dev/)** | Rich Harris, Evan You & Contributors | `MIT` | Compiler antarmuka reaktif zero-VDOM berbasis Runes dan toolchain build modern |
| **[CodeMirror 6](https://codemirror.net/)** | Marijn Haverbeke & Contributors | `MIT` | Editor kode modular untuk Side-by-Side Pine Script v6 IDE |

### 2. Aset Visual, Ikonografi, Logo Multi-Aset & Tipografi
| Aset / Pustaka | Pembuat / Kurator | Lisensi | Cakupan di `trawangan` |
| :--- | :--- | :---: | :--- |
| **[Lucide Icons](https://lucide.dev/)** (`@lucide/svelte`) | Lucide Contributors (fork Feather Icons) | `ISC / MIT` | Ikonografi antarmuka terminal, toolbar gambar, dock kanan, dan modal pengaturan |
| **[Web3Icons](https://github.com/0xa3k5/web3icons)** (`@0xa3k5/web3icons`) | 0xa3k5 & Contributors | `MIT` | Koleksi ikon SVG token & aset kripto utama (`static/icons/coins/` + CDN) |
| **[Cryptocurrency Icons](https://github.com/spothq/cryptocurrency-icons)** | SpotHQ & Contributors | `MIT / CC0-1.0` | Set ikon SVG kripto cadangan lapis kedua |
| **[Circle Flags](https://github.com/HatScripts/circle-flags)** | HatScripts & Contributors | `MIT` | Ikon bendera negara & mata uang fiat bulat (`static/icons/flags/`, `IDR`/`USD`/`EUR`) |
| **[Global Stock Logos](https://github.com/MrChartist/global-stock-logos)** | MrChartist | `Open Curated (Fair Use)` | Logo vektor SVG perusahaan saham global & AS (`static/icons/stocks/`) |
| **[Ticker Logos](https://github.com/davidepalazzo/ticker-logos)**, **[NVSTly Icons](https://github.com/nvstly/icons)**, **[ShaadyEmad Ticker Logos](https://github.com/ShaadyEmad/ticker-logos)** & **Favicon Emiten IDX (`IDX_COMPANY_DOMAINS`)** | Davide Palazzo, NVSTly, Shaady Emad & Emiten IDX | `MIT / Open Curated / Fair Use` | Logo cadangan saham AS, ETF, token kripto, dan favicon domain resmi emiten IDX |
| **[Plus Jakarta Sans](https://github.com/tokotype/PlusJakartaSans)** | Gumpita Rahayu / Tokotype | `OFL-1.1` | Font geometris untuk wordmark lowercase `trawangan` dan antarmuka UI |
| **[JetBrains Mono](https://www.jetbrains.com/lp/mono/)** | JetBrains s.r.o. (Philipp Nurullin & Konstantin Bulenkov) | `OFL-1.1` | Font monospasi tabular untuk sumbu harga, R-multiple, telemetri, dan kode Pine Script |
| **Aset Orisinal `trawangan`** | Kaleksanan Barqi Aji Massani | `Apache-2.0` | Ikon komoditas (`GOLD`, `SILVER`, `OIL`, `NATGAS`, `COPPER`), ikon makro (`TOTAL`..`USDT.D`), logo monogram, 37 preset tema, dan audio Web Audio API |

### 3. Sumber Data Pasar, Makro & Kalender Publik
- **Bursa Kripto (Direct REST/WebSocket):** Binance, Indodax, Bitunix, Hyperliquid, dan Coinbase Exchange.
- **Kalibrasi Indeks Makro Lokal (`Crypto Macro Index`):** [CoinGecko Public API](https://www.coingecko.com/) dan [DefiLlama Stablecoins API](https://defillama.com/).
- **Saham IDX, Komoditas COMEX & Indeks AS:** Yahoo Finance (`DELAYED 15M`).
- **Forex & Logam Mulia Spot:** Feed data historis publik [Dukascopy](https://www.dukascopy.com) (tanpa API key).
- **Kalender Makroekonomi Mingguan:** Fair Economy / ForexFactory Public Calendar Feed.

> [!NOTE]
> **Sanggahan Merek Dagang (Nominative Fair Use):** Seluruh nama bursa, ticker saham, logo token kripto, dan logo emiten perusahaan (termasuk IDX dan AS) tetap merupakan hak cipta dan merek dagang pemilik masing-masing, dan hanya ditampilkan untuk identifikasi instrumen analisis teknikal.

---

## Lisensi & Atribusi Wajib (Apache 2.0 + `NOTICE`)

Didistribusikan di bawah **Apache License, Version 2.0** (lihat [LICENSE](LICENSE) dan [NOTICE](NOTICE)).

> [!WARNING]
> **Kewajiban Atribusi Eksplisit (Klausul 4d Apache License 2.0):**  
> Setiap pihak yang melakukan fork, memodifikasi, atau mendistribusikan ulang perangkat lunak ini (baik kode sumber maupun biner) **wajib** menyertakan atribusi pembuat asli (**Kaleksanan Barqi Aji Massani, `https://github.com/KaleksananBarqi/trawangan`**) secara jelas dan terlihat di dalam berkas `NOTICE`, dokumentasi/README, serta dialog **"Tentang Aplikasi / About"** pada antarmuka pengguna karya turunannya.
