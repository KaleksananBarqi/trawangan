# Panduan Pemula (Klik per Klik): Notif Bitunix & Alert 24/7 di Cloudflare Gratis

Kalau kamu baru pertama kali memakai Cloudflare, tenang saja — **kamu tidak perlu bisa coding, tidak perlu pakai terminal, dan tidak perlu kartu kredit.** Cukup ikuti urutan klik di bawah satu per satu sampai selesai (±10 menit).

---

## Pahami Dulu Bedanya (1 Menit)

Ada **2 pilihan** di `trawangan`:

| Pilihan | Kapan notifikasi masuk HP? | Perlu Cloudflare? |
|---|---|---|
| **A. Bitunix Webhook saja** | Hanya saat laptop & `trawangan` menyala | **Tidak perlu.** Cukup Langkah 1 saja |
| **B. + Cloud Alert Relay 24/7** | Tetap menyala **meski laptop mati** (dicek tiap 1 menit) | **Ya** (ikut Langkah 1 sampai 7) |

Analoginya sederhana: **Cloudflare Worker** itu seperti "penjaga malam gratis" yang hidup 24 jam di internet. Saat laptop kamu mati, dialah yang tiap 1 menit mengecek harga koin, lalu mengirim pesan ke aplikasi Bitunix di HP kamu kalau harga menyentuh target.

> **Batasan Cloud Relay 24/7:** Hanya memantau **Price Alert garis horizontal** (`crossing`, `crossing_up`, `crossing_down`, `above`, `below`, `greater_than`, `less_than`). Alert Trendline & Pine Script tetap berjalan lokal saat laptop menyala.

---

## Checklist Sebelum Mulai

Siapkan 3 hal ini:
1. Browser di laptop (Chrome / Firefox / Edge).
2. Email aktif untuk daftar akun Cloudflare gratis.
3. Aplikasi **Bitunix** sudah terpasang dan login di HP kamu.

---

## Langkah 1: Ambil Webhook URL dari Bitunix (Wajib)

1. Buka website **Bitunix** di browser laptop dan login ke akunmu.
2. Masuk ke halaman **Chart** (bisa Futures atau Spot).
3. Cari dan klik tombol **Super Alert** di area chart.
4. Di dalam jendela Super Alert, pindah ke tab **TradingView** (kadang bertuliskan **Webhook**).
5. Kamu akan melihat sebuah link panjang berawalan `https://...` → klik **Copy** untuk menyalinnya.
   - Simpan sementara link ini (misalnya tempel di Notepad). **Jangan dibagikan ke orang lain** karena siapa pun yang punya link ini bisa mengirim alert ke HP kamu.
6. Sekarang pegang **HP kamu**:
   - Buka **Settings HP → Apps / Aplikasi → Bitunix → Notifications / Notifikasi** → pastikan **ON (Diizinkan)**.
   - Buka aplikasi **Bitunix** → masuk pengaturan notifikasi di dalam app → aktifkan **Alert / Super Alert Push Notification**.

### Tes cepat dulu (biar yakin Bitunix beres)
1. Buka `trawangan` → klik ikon **Pengaturan (⚙️)** → tab **Umum (General)**.
2. Cari kotak **Bitunix Super Alert Webhook**.
3. Nyalakan sakelarnya, tempel link `https://...` tadi di kolom **Webhook URL**.
4. Klik **Tes Kirim ke Bitunix**.
5. Cek HP kamu — dalam beberapa detik harusnya muncul notifikasi tes di aplikasi Bitunix.

> Kalau kamu **tidak butuh** notif saat laptop mati, **sudah cukup sampai sini!**  
> Kalau mau **tetap dapat notif saat laptop mati**, lanjut ke **Langkah 2**.

---

## Langkah 2: Bikin Akun Cloudflare Gratis (2 Menit)

1. Buka alamat ini di browser: [https://dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up)
2. Isi **Email** dan **Password** → klik **Create Account**.
3. Buka kotak masuk email kamu, cari email dari Cloudflare, lalu klik link verifikasi di dalamnya.
4. Setelah masuk ke halaman **Cloudflare Dashboard**, jika muncul tawaran paket berbayar atau "Add a domain", **abaikan saja** (kita hanya pakai fitur Workers gratis tanpa domain dan tanpa kartu kredit).

---

## Langkah 3: Bikin "Buku Catatan" untuk Menyimpan Alert (`ALERTS_KV`)

Cloudflare Worker butuh tempat kecil bernama **KV** untuk menyimpan daftar alert kamu.

1. Di menu sebelah **kiri** Cloudflare Dashboard, cari dan klik:  
   **Storage & Databases** → **KV** *(pada tampilan lama tertulis **Workers & Pages → KV**)*.
2. Klik tombol biru **Create** (atau **Create a namespace**).
3. Di kolom **Namespace Name**, ketik **persis seperti ini**:
   ```text
   ALERTS_KV
   ```
   *(Huruf besar semua, pakai garis bawah `_`, tanpa spasi di awal/akhir.)*
4. Klik **Add** / **Create**. Selesai!

---

## Langkah 4: Bikin "Penjaga Malam" (Cloudflare Worker) & Tempel Kodenya

1. Di menu sebelah **kiri**, klik **Compute (Workers)** → **Workers & Pages** *(tampilan lama: **Workers & Pages**)*.
2. Klik tombol **Create** → pilih tab **Workers** → klik **Create Worker** (atau **Start with Hello World!**).
3. Di kolom nama Worker, ketik misalnya:
   ```text
   trawangan-alert-relay
   ```
4. Klik tombol **Deploy** (biarkan isi contoh bawaannya dulu, nanti kita ganti di langkah berikutnya).
5. Setelah berhasil di-deploy, klik tombol **Edit code** di pojok kanan atas.
6. Di editor sebelah kiri, klik di dalam kotak kode → tekan **`Ctrl+A`** lalu **`Backspace`** (hapus semua isi contoh sampai kosong).
7. Sekarang buka file ini di folder proyek `trawangan` pada laptop kamu (bisa dibuka pakai Notepad / VS Code):
   ```text
   workers/trawangan-alert-relay/worker-dashboard.js
   ```
   - File ini **JavaScript murni** khusus untuk di-paste ke Dashboard Cloudflare — sudah siap pakai tanpa compile!
   - Tekan **`Ctrl+A`** lalu **`Ctrl+C`** untuk menyalin **seluruh** isinya.
8. Kembali ke browser Cloudflare (**Edit code**), klik di dalam kotak kode yang kosong tadi → tekan **`Ctrl+V`** (tempel).
9. Klik tombol **Deploy** di pojok kanan atas.
10. Setelah muncul pesan sukses deploy, klik tombol **← Back** (panah kembali di kiri atas editor) untuk kembali ke halaman pengaturan Worker kamu.

---

## Langkah 5: Hubungkan Worker ke `ALERTS_KV` & Pasang Jadwal Cek 1 Menit

Masih di halaman Worker `trawangan-alert-relay` kamu di Cloudflare Dashboard, klik tab **Settings** (di bar atas).

### 5A. Hubungkan ke `ALERTS_KV` (Binding)
1. Di menu samping tab **Settings**, klik **Bindings**.
2. Klik tombol **Add binding** → pilih **KV namespace**.
3. Isi **persis** seperti ini:
   - **Variable name:** `ALERTS_KV` *(huruf besar semua!)*
   - **KV namespace:** pilih **`ALERTS_KV`** dari dropdown (yang kamu buat di Langkah 3).
4. Klik **Add binding** / **Save**.

### 5B. Aktifkan Jadwal Pengecekan Tiap 1 Menit (Cron)
1. Masih di tab **Settings**, klik **Trigger Events** (di beberapa tampilan disebut **Triggers**).
2. Di bagian **Cron Triggers**, klik **Add Cron Trigger**.
3. Pilih mode **Cron expression** (atau kotak isian cron), lalu ketik **persis** 5 bintang yang dipisah spasi:
   ```text
   * * * * *
   ```
   *(Artinya: jalankan pengecekan harga setiap 1 menit, 24 jam sehari.)*
4. Klik **Add trigger** / **Save**.

### 5C. Isi Kunci Rahasia (Variables & Secrets)
1. Buat sendiri satu **kata sandi rahasia** yang agak panjang (bebas, minimal 16 karakter), misalnya:
   ```text
   trw-kunci-pribadi-839201-abcd
   ```
   **Catat kata sandi ini** — nanti dipakai lagi di Langkah 6.
2. Masih di tab **Settings**, klik **Variables and Secrets**.
3. Klik tombol **Add**.
4. Untuk setiap baris di tabel di bawah, **pilih Type = `Secret`** (supaya terenkripsi & tidak terlihat orang lain):

| Variable name (ketik persis) | Wajib? | Value (isi dengan...) |
|---|---|---|
| `RELAY_SECRET` | **Wajib** | Kata sandi rahasia buatan kamu barusan (contoh: `trw-kunci-pribadi-839201-abcd`) |
| `BITUNIX_WEBHOOK_URL` | **Wajib** *(jika pakai Bitunix)* | Link `https://...` dari **Langkah 1** |
| `TELEGRAM_BOT_TOKEN` | Opsional | Token bot Telegram dari `@BotFather` (kalau mau backup notif ke Telegram juga) |
| `TELEGRAM_CHAT_ID` | Opsional | Angka Chat ID Telegram kamu |
| `BITUNIX_WEBHOOK_TEMPLATE` | Opsional | Kosongkan saja (default sudah rapi). Mendukung `{{symbol}}`, `{{price}}`, `{{target}}`, `{{condition}}`, `{{label}}`, `{{time}}` |

5. Setiap selesai menambah baris, klik **Save** / **Deploy** jika muncul tombol konfirmasi kuning/biru di bawah.

### 5D. Salin URL Worker Kamu
1. Di halaman utama Worker `trawangan-alert-relay` (tab **Overview** atau bagian atas **Settings → Domains & Routes**), cari link `workers.dev` milikmu.
2. Bentuknya seperti ini:
   ```text
   https://trawangan-alert-relay.nama-subdomain-kamu.workers.dev
   ```
3. **Salin URL tersebut** (pastikan diawali `https://` dan **tanpa** `/` tambahan di ujung tidak masalah).

---

## Langkah 6: Hubungkan ke `trawangan`

1. Buka aplikasi **`trawangan`** → klik **Pengaturan (⚙️)** → tab **Umum (General)**.
2. Gulir ke kartu **Cloud Alert Relay 24/7 (Opsional — Laptop Mati Tetap Aktif)**.
3. Isi 2 kolom:
   - **Worker URL:** tempel link `https://trawangan-alert-relay...workers.dev` dari Langkah 5D.
   - **Shared Secret:** tempel kata sandi **`RELAY_SECRET`** yang **sama persis** dengan Langkah 5C.
4. Nyalakan sakelar **Cloud Alert Relay 24/7**.
5. Klik tombol **Tes Koneksi & Tes Bitunix**.

### Tanda Berhasil ✅
- Di `trawangan` muncul tulisan hijau: **`✓ Terhubung & tes terkirim!`**
- Di HP kamu muncul notifikasi tes di aplikasi **Bitunix** (dan/atau Telegram jika diisi).

---

## Langkah 7: Cara Memakai & Tes Laptop Mati

1. Buat satu **Price Alert garis horizontal** (misalnya klik kanan di chart dekat harga sekarang → `+ Buat Alert`).
   - Pilih kondisi `crossing_up` atau `crossing_down`.
2. Tunggu 2 detik — `trawangan` otomatis mengirim alert itu ke Cloudflare (status sync terlihat di badge Settings).
3. **Penting soal menit pertama:** Untuk kondisi `crossing` / `crossing_up` / `crossing_down` / `above` / `below`, menit ke-1 dipakai sebagai **patokan harga awal (baseline)** supaya tidak terjadi *false trigger*. Alert baru terpicu kalau di menit berikutnya harga benar-benar menyeberangi garis target.
4. Sekarang coba tutup `trawangan`. Saat harga melewati target, notif tetap masuk ke HP!
5. Saat nanti `trawangan` dibuka lagi, aplikasi otomatis menarik status alert yang sudah terpicu selama kamu offline.

---

## Kalau Ada Error (Troubleshooting)

| Pesan / Gejala | Penyebab paling sering | Cara bereskan |
|---|---|---|
| **Error `401 Unauthorized`** | `Shared Secret` di `trawangan` beda dengan `RELAY_SECRET` di Cloudflare (atau ada spasi ikut ter-copy) | Cek ulang `Settings → Variables and Secrets → RELAY_SECRET` lalu samakan persis dengan kolom Shared Secret di `trawangan` |
| **Error `ALERTS_KV` / KV tidak ditemukan** | Lupa menambah binding KV, atau salah eja nama variabel | Buka `Settings → Bindings`, pastikan ada KV Namespace dengan **Variable name** persis `ALERTS_KV` |
| **Error `HTTP 400` saat klik Tes** | `BITUNIX_WEBHOOK_URL` belum diisi di Cloudflare Secrets (dan Telegram juga kosong) | Tambahkan `BITUNIX_WEBHOOK_URL` bertipe **Secret** di `Settings → Variables and Secrets`, lalu klik Deploy |
| **Tes berhasil, tapi alert tidak pernah jalan saat laptop mati** | Cron Trigger belum dipasang | Buka `Settings → Trigger Events → Cron Triggers`, pastikan ada `* * * * *` |
| **Simbol `bitunix-cfd` (Forex/Emas) tidak bunyi** | Endpoint CFD publik kadang dibatasi jaringan/WAF | Worker memakai timeout **8 detik** dan tidak pernah salah mengambil harga dari Spot Crypto; bila terblokir, alert CFD akan dilewati otomatis dengan catatan log di Worker |
| **Takut melebihi batas gratis Cloudflare** | Tidak perlu khawatir | Cron 1 menit = **1.440 kali/hari** (batas gratis Request = **100.000/hari**). Worker juga menggabungkan query untuk simbol yang sama. Kalau mau lebih hemat lagi, ubah Cron jadi `*/2 * * * *` (tiap 2 menit) |

---

## Lampiran Opsional: Jalur Terminal (Wrangler CLI)

Kalau kamu lebih suka deploy lewat terminal (memerlukan Node.js):

```bash
cd workers/trawangan-alert-relay
npx wrangler login
npx wrangler kv namespace create ALERTS_KV
# Salin ID & preview_id ke wrangler.toml, lalu:
npx wrangler deploy
npx wrangler secret put RELAY_SECRET
npx wrangler secret put BITUNIX_WEBHOOK_URL
```
*(Bila ada perubahan kode di `src/index.ts`, jangan lupa jalankan ulang generator `worker-dashboard.js` agar file paste Dashboard tetap sinkron.)*

### Keamanan
- `bitunixWebhookUrl`, `telegramBotToken`, dan `cloudRelaySecret` **tidak pernah dibocorkan** ke MCP Bridge lokal (`trawangan://alerts/list` maupun `list_price_alerts`).
- Kamu bebas mengganti `RELAY_SECRET` kapan saja di Cloudflare Secrets lalu memperbaruinya di Settings `trawangan`.
