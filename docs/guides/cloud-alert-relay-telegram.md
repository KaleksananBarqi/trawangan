# Panduan Pemula (Klik per Klik): Alert Telegram 24/7 di Cloudflare Gratis

Dengan panduan ini, **notifikasi Price Alert `trawangan` tetap masuk ke Telegram HP kamu meskipun aplikasi ditutup dan laptop dimatikan**. Tidak perlu bisa coding, tidak perlu pakai terminal, dan tidak perlu kartu kredit (±10 menit).

---

## Pahami Dulu Bedanya (1 Menit)

| Pilihan | Kapan notifikasi masuk HP? | Perlu Cloudflare? |
|---|---|---|
| **A. Telegram / Discord di `trawangan` saja** | Hanya saat laptop & `trawangan` menyala | **Tidak perlu.** Cukup Langkah 1 |
| **B. + Cloud Alert Relay 24/7** | Tetap menyala **meski laptop mati** (dicek tiap 1 menit oleh Cloudflare) | **Ya** (ikuti Langkah 1 sampai 7) |

> **Kenapa Telegram (bukan Bitunix Super Alert Webhook)?**  
> Endpoint webhook TradingView milik Bitunix (`openapi.bitunix.com/.../tv/webhook`) diproteksi Cloudflare/WAF (`403 Access restricted`) dan menolak request di luar server resmi TradingView. Telegram Bot 100% gratis, resmi, cepat, dan terjamin jalan 24/7 dari edge Cloudflare.

> **Batasan Cloud Relay 24/7:** Khusus memantau **Price Alert garis horizontal** (`crossing`, `crossing_up`, `crossing_down`, `above`, `below`, `greater_than`, `less_than`). Alert Trendline & Pine Script tetap berjalan lokal saat `trawangan` terbuka.

---

## Bagaimana Cloudflare "Tahu" Harga Koin Saat Laptop Mati?

```text
trawangan (kamu bikin alert)
   └─► simpan daftar alert ke Cloudflare KV (ALERTS_KV)

Tiap 1 menit (Cron * * * * *):
Cloudflare Worker bangun sendiri di internet
   ├─► 1. Baca daftar alert aktif dari ALERTS_KV
   ├─► 2. Ambil harga live publik langsung dari API bursa sesuai providerId alert
   │      (Binance Spot/Futures, Bitunix Spot/Futures, Bybit, OKX, Bitunix CFD)
   │      * banyak alert pada bursa & simbol yang sama digabung jadi 1 request
   ├─► 3. Bandingkan harga menit ini vs menit sebelumnya (baseline)
   │      • Menit ke-1 hanya mencatat harga awal (mencegah false trigger)
   │      • Menit ke-2+ bila harga benar-benar menembus target → TRIGGER!
   ├─► 4. Kirim pesan langsung ke Telegram API (masuk HP kamu!)
   └─► 5. Tandai alert "once" jadi triggered di ALERTS_KV (agar tidak spam)

Saat laptop & trawangan dibuka lagi:
   └─► trawangan tarik status dari Worker (/status) → alert lokal ikut ditandai terpicu
```

*Catatan praktis:* karena pengecekan Cloudflare Free Tier berjalan **tiap 1 menit**, ada jeda paling banyak ±60 detik dibanding mode lokal. Pergerakan *wick* kilat beberapa detik yang langsung berbalik sebelum menit berikutnya bisa saja tidak tertangkap saat laptop mati.

---

## Langkah 1: Siapkan Bot Telegram (Token + Chat ID)

1. Buka Telegram, cari **`@BotFather`** (ada centang biru).
2. Kirim `/newbot`, ikuti instruksi untuk memberi nama bot dan username (harus berakhiran `bot`).
3. Simpan **Bot Token** yang diberikan (contoh bentuk: `123456789:AAH...`).
4. **Wajib:** buka chat dengan bot barumu lalu tekan **Start** agar bot diizinkan mengirim pesan.
5. Untuk mendapatkan **Chat ID**, cari **`@userinfobot`** di Telegram → tekan **Start** → salin angka **Id** kamu (contoh: `1256933697`).
6. *(Opsional)* Tes dulu lewat **`trawangan → Pengaturan (⚙️) → Umum → Notifikasi Bot Telegram`** → klik **`Tes Telegram`**.
   - **Bedakan 2 tombol tes:**
     - **`Tes Telegram`** = tes kirim langsung dari **laptopmu** (saat app menyala).
     - **`Tes Koneksi & Tes Telegram`** (di kartu Cloud Alert Relay) = tes koneksi ke **Cloudflare Worker** + kirim pesan dari **server Cloudflare** (simulasi saat laptop mati).
   - *Tips:* di Telegram HP, pasang **nada dering khusus** untuk chat bot alert ini supaya langsung terasa seperti alarm trading.

> Kalau kamu **tidak butuh** notif saat laptop mati, **sudah cukup sampai sini!**  
> Kalau mau **tetap dapat notif saat laptop mati**, lanjut ke **Langkah 2**.

---

## Langkah 2: Bikin Akun Cloudflare Gratis (2 Menit)

1. Buka [https://dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).
2. Isi **Email** dan **Password** → klik **Create Account**.
3. Verifikasi email kamu lewat tautan dari Cloudflare.
4. Abaikan tawaran upgrade paket atau *"Add a domain"* — Workers Free Tier gratis tanpa domain dan tanpa kartu kredit.

---

## Langkah 3: Bikin Tempat Penyimpanan Alert (`ALERTS_KV`)

1. Di menu sebelah **kiri** Cloudflare Dashboard, klik **Storage & Databases → KV** *(tampilan lama: **Workers & Pages → KV**)*.
2. Klik **Create** (atau **Create a namespace**).
3. Beri nama namespace **`ALERTS_KV`** *(boleh nama lain, misalnya `alert_trawangan`, karena nanti yang wajib persis adalah **Variable name** di Langkah 5A)*.
4. Klik **Add** / **Create**.

---

## Langkah 4: Bikin Worker & Tempel Kodenya Langsung dari `trawangan`

1. Di menu sebelah **kiri**, klik **Compute → Workers & Pages**.
2. Klik **Create** → tab **Workers** → **Create Worker** (atau **Start with Hello World!**).
3. Beri nama Worker, misalnya **`trawangan-alert`**.
4. Klik **Deploy** (biarkan isi contoh bawaannya dulu).
5. Klik tombol **`</> Edit code`** di pojok kanan atas.
6. Klik di dalam kotak kode → tekan **`Ctrl+A`** lalu **`Backspace`** sampai kosong.
7. Buka aplikasi **`trawangan` → Pengaturan (⚙️) → Umum → kartu Cloud Alert Relay 24/7** → klik tombol **`Salin Kode Worker (.js)`** *(tidak perlu buka repo atau GitHub!)*
   - Tersedia juga tombol **`Unduh .js`** dan **`Lihat Kode`** di sebelahnya.
8. Kembali ke browser Cloudflare (**Edit code**), klik di dalam kotak kosong → tekan **`Ctrl+V`**.
9. Klik **`Deploy`** di pojok kanan atas.
10. Klik **`← Back`** untuk kembali ke halaman Worker kamu.

---

## Langkah 5: Sambungkan KV, Cron 1 Menit, dan Secret

Masih di halaman Worker kamu, buka tab **`Settings`** (di bar atas) — pastikan kamu berada di lingkungan **`Production`** (bukan `Previews Base` atau `Builds`).

### 5A. Sambungkan KV Namespace (`Bindings`)
1. Di menu kanan **Settings**, klik **`Bindings`** → klik **`+ Add binding`** → pilih **`KV namespace`**.
2. **Name / Variable name:** ketik **persis huruf besar**:
   ```text
   ALERTS_KV
   ```
3. **Value / KV namespace:** pilih namespace yang kamu buat di Langkah 3 (mis. `ALERTS_KV` atau `alert_trawangan`).
4. Klik **Add binding / Save**.

### 5B. Aktifkan Cron 1 Menit (`Trigger events`)
1. Di menu kanan **Settings**, klik **`Trigger events`** → bagian **Cron Triggers** → klik **Add Cron Trigger**.
2. Ketik **persis** 5 bintang dipisah spasi:
   ```text
   * * * * *
   ```
3. Klik **Add trigger / Save**.

### 5C. Isi 3 Secret Wajib (`Variables and secrets`)
> ⚠️ **Kesalahan paling sering!** Jangan menamai variabelnya `alert_trawangan` atau `ALERT_TRAWANGAN` — kode Worker secara harfiah membaca **3 nama persis** di tabel bawah. Jika muncul kotak kuning *"Update your Wrangler configuration"*, **abaikan saja** (itu khusus pengguna Wrangler CLI).

1. Buat satu **Shared Secret** pendek/sedang yang mudah diketik ulang **tanpa huruf berulang** (misalnya `trw-pribadi-849201-xk`). Jangan gunakan huruf berulang panjang seperti `tesssssssssss` karena mudah meleset saat diketik di kolom password.
2. Di menu kanan **Settings**, klik **`Variables and secrets`** (bagian **Runtime variables and secrets → Production**) → klik **`+ Add variable`**.
3. Pastikan memilih **`Type: Secret`** (bukan `Variable` biasa) untuk ketiga baris ini:

| Type | Name *(ketik persis, huruf besar!)* | Value |
|---|---|---|
| `Secret` | **`RELAY_SECRET`** | Kata sandi rahasia buatan kamu (dipakai lagi di Langkah 6) |
| `Secret` | **`TELEGRAM_BOT_TOKEN`** | Bot Token Telegram kamu dari `@BotFather` |
| `Secret` | **`TELEGRAM_CHAT_ID`** | Angka Chat ID Telegram kamu (contoh: `1256933697`) |

4. Bila muncul tombol **Save / Deploy**, klik dan tunggu **±5–10 detik** sampai deployment terbaru berstatus **Active** di tab **`Deployments`**.

### 5D. Salin URL Worker Kamu
Buka tab **`Overview`** (atau **`Settings → Domains`**), salin URL `workers.dev` milikmu, contoh:
```text
https://trawangan-alert.nama-subdomain-kamu.workers.dev
```
*(Boleh pakai `/` di akhir atau tidak — `trawangan` merapikannya otomatis.)*

---

## Langkah 6: Hubungkan ke `trawangan`

1. Buka **`trawangan` → Pengaturan (⚙️) → Umum → kartu Cloud Alert Relay 24/7**.
2. Isi:
   - **Worker URL:** tempel URL `https://...workers.dev` dari Langkah 5D.
   - **Shared Secret (RELAY_SECRET):** tempel nilai **`RELAY_SECRET`** yang **sama persis** (klik ikon mata di kolom input untuk memastikan tidak ada huruf kurang/lebih atau spasi tersembunyi).
3. Aktifkan sakelar **Cloud Alert Relay 24/7**.
4. Klik **`Tes Koneksi & Tes Telegram`**.

### Di Mana Badge `Tersinkron`?
Di **dalam kartu `Cloud Alert Relay 24/7`**, tepat di bawah deskripsi *"Hubungkan ke Cloudflare Worker mandiri milik Anda..."* dan di atas kolom **Worker URL**:
- **`Nonaktif`** — sakelar Cloud Alert Relay mati.
- **`Menyinkronkan...`** — sedang mengirim daftar alert ke Cloudflare.
- **`✓ Tersinkron (N) · HH:mm:ss`** — berhasil! `N` adalah jumlah Price Alert horizontal aktif.
- **`⚠ Gagal sync: ...`** — error terakhir (jika secret/URL baru diperbaiki, klik **`Tes Koneksi & Tes Telegram`** lagi untuk menghapus badge error lama dan memicu sync ulang langsung).

### Tanda Berhasil ✅
- Muncul pesan hijau **`✓ Terhubung & tes terkirim!`**
- Pesan **`🔔 Price Alert (Cloud 24/7): BTCUSDT — Tes Cloud Alert Relay 24/7 dari Cloudflare Worker`** masuk ke **Telegram HP kamu**!

---

## Langkah 7: Cara Memakai & Tes Laptop Mati

1. Buat satu **Price Alert garis horizontal** (`crossing_up` atau `crossing_down`).
2. Tunggu ±2 detik sampai badge di Settings menunjukkan **`✓ Tersinkron`**.
3. **Menit pertama = baseline:** untuk kondisi `crossing`, `crossing_up`, `crossing_down`, `above`, dan `below`, menit pertama hanya menetapkan patokan harga awal agar tidak terjadi *false trigger*. Alert baru terpicu saat harga benar-benar menyeberangi target di menit berikutnya.
4. Tutup `trawangan` / matikan laptop — saat harga tembus target, notifikasi tetap masuk Telegram HP.
5. Saat `trawangan` dibuka kembali, status alert yang sudah terpicu saat offline otomatis ditarik dari Worker (`GET /status`).

---

## Troubleshooting Umum

| Gejala / Error | Penyebab Paling Sering | Solusi |
|---|---|---|
| **`HTTP 401: Unauthorized: Bearer RELAY_SECRET tidak valid.`** | 1) Nama variabel di Cloudflare bukan `RELAY_SECRET` (mis. masih `alert_trawangan`/`ALERT_TRAWANGAN`)<br>2) Ditaruh di *Build variables* / *Previews*, bukan **Runtime variables and secrets → Production**<br>3) Belum klik **Deploy** / tunggu 5–10 detik<br>4) Typo huruf berulang atau spasi ikut tersalin | Buka **Settings → Variables and secrets → Production**, pastikan **Name** persis `RELAY_SECRET` (Type: `Secret`), nilai cocok persis dengan kolom Shared Secret (cek pakai ikon mata), lalu klik Deploy |
| **`Error ALERTS_KV` tidak ditemukan** | Lupa binding KV atau salah eja nama binding | Buka **Settings → Bindings**, pastikan ada KV Namespace dengan **Name** persis `ALERTS_KV` |
| **`HTTP 400` saat klik Tes** | `TELEGRAM_BOT_TOKEN` atau `TELEGRAM_CHAT_ID` belum diset di Cloudflare Secrets | Tambahkan keduanya (Type: `Secret`) di **Runtime variables and secrets**, lalu Deploy |
| **`Load failed` (khusus versi lama)** | Di versi lama WebKitGTK Linux memblokir `PUT`/header `Authorization` lewat `fetch` | Pastikan memakai `trawangan` versi terbaru (seluruh `GET`/`POST`/`PUT` sudah lewat native Rust IPC) |
| **Tes berhasil, tapi alert tidak pernah jalan saat laptop mati** | Cron Trigger belum terpasang | Buka **Settings → Trigger events → Cron Triggers**, pastikan ada `* * * * *` |
| **Sudah tes sukses tapi badge lama `Gagal sync` masih tampil** | Status sync lama belum ter-reset (terjadi pada build sebelum `350f816`) | Update ke build terbaru lalu klik **`Tes Koneksi & Tes Telegram`** lagi; badge langsung reset dan sync otomatis |
| **Simbol `bitunix-cfd` (Forex/Emas) tidak bunyi** | Endpoint CFD publik kadang dibatasi WAF | Worker memakai timeout 8 detik dan tidak fallback ke Spot Crypto; alert CFD yang gagal dibaca di-skip dengan catatan log di Worker |
| **Khawatir lewat kuota gratis Cloudflare** | Aman | Cron 1 menit = 1.440 eksekusi/hari (batas gratis Request = 100.000/hari). Bisa dihemat ke `*/2 * * * *` jika perlu |

---

## Keamanan & Privasi

- **Jangan pernah** membagikan `RELAY_SECRET`, `TELEGRAM_BOT_TOKEN`, atau screenshot yang memperlihatkan nilai secret di chat/forum publik. Bila terlanjur tersebar, segera ganti nilainya di **Cloudflare → Settings → Variables and secrets** dan di **Settings `trawangan`**.
- `telegramBotToken`, `discordWebhookUrl`, dan `cloudRelaySecret` **tidak pernah dibocorkan** ke Local MCP Bridge (`trawangan://alerts/list` maupun `list_price_alerts`).

---

## Lampiran Opsional: Deploy via Wrangler CLI

```bash
cd workers/trawangan-alert-relay
npx wrangler login
npx wrangler kv namespace create ALERTS_KV
# Salin id & preview_id ke wrangler.toml
npx wrangler secret put RELAY_SECRET
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler deploy
```
