# Panduan Lengkap: Bitunix Super Alert Webhook & Cloud Alert Relay 24/7

Panduan ini menjelaskan cara menghubungkan `trawangan` ke **Bitunix Super Alert Webhook** agar notifikasi alert bisa masuk ke aplikasi HP Bitunix, serta cara memasang **Cloud Alert Relay 24/7** opsional berbasis **Cloudflare Workers (Free Tier)** supaya **Price Alert horizontal tetap aktif meski laptop/PC dimatikan**.

> **Catatan Cakupan:**
> - **Saat laptop menyala (`trawangan` terbuka):** Notifikasi lokal mendukung **Price Alert horizontal**, **Trendline Alert**, dan **Pine Script Alert** ke Desktop OS, Telegram, Discord, dan Bitunix Super Alert Webhook.
> - **Saat laptop mati (Cloud Alert Relay 24/7):** Khusus **Price Alert horizontal aktif** (`crossing`, `crossing_up`, `crossing_down`, `greater_than`, `less_than`, `above`, `below`), dicek setiap **1 menit** oleh Cron Cloudflare Workers. Fitur ini **100% opsional** (bawaannya nonaktif).

---

## Langkah 1: Ambil Bitunix Super Alert Webhook URL & Aktifkan Push Notification

1. Buka website **Bitunix** melalui browser dan masuk ke akun Anda.
2. Masuk ke halaman **Chart** (Futures atau Spot), lalu buka panel **Super Alert**.
3. Pilih tab **TradingView** (atau tab **Webhook** pada form pembuatan alert).
4. **Copy Webhook URL** yang disediakan Bitunix (biasanya berawalan `https://...`).
   - Jaga kerahasiaan URL ini karena siapa pun yang memilikinya bisa mengirim pesan alert ke akun Anda.
5. Buka **Bitunix Mobile App** di HP Anda:
   - Pastikan **izin notifikasi OS** untuk aplikasi Bitunix sudah aktif (Settings HP → Apps → Bitunix → Notifications).
   - Di dalam aplikasi Bitunix, aktifkan **Push Notification** untuk kategori **Alert / Super Alert**.

> **Tes cepat lokal (tanpa Cloudflare):**  
> Jika hanya butuh notifikasi saat laptop menyala, cukup tempel Webhook URL tadi ke `trawangan → Settings → General → Bitunix Super Alert Webhook`, aktifkan toggle, lalu klik **Tes Kirim ke Bitunix**. Jika berhasil, notifikasi akan muncul di HP Anda dalam beberapa detik.

---

## Langkah 2: Daftar Akun Cloudflare Workers Gratis

1. Buka [https://dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).
2. Buat akun baru menggunakan email Anda dan lakukan verifikasi email.
3. Paket **Cloudflare Workers Free Tier** **tidak memerlukan kartu kredit** dan menyediakan kuota hingga **100.000 request/hari** serta **Cron Triggers gratis** — sangat lega untuk pemakaian pribadi.

---

## Langkah 3: Buat KV Namespace `ALERTS_KV` & Deploy Worker

Anda dapat memilih **salah satu** dari dua jalur berikut (hasil akhirnya sama persis):

### Jalur A: Tanpa Terminal (Langsung di Cloudflare Dashboard)

1. Di Cloudflare Dashboard, buka menu **Storage & Databases → Workers KV**.
2. Klik **Create**, beri nama **`ALERTS_KV`**, lalu simpan.
3. Buka menu **Workers & Pages → Create → Create Worker**.
4. Beri nama Worker, misalnya **`trawangan-alert-relay`**, lalu klik **Deploy** (bawaan dulu).
5. Klik **Edit code**, hapus isi contoh, lalu salin-tempel seluruh kode dari berkas:
   ```text
   workers/trawangan-alert-relay/src/index.ts
   ```
   > Worker ini dibuat tanpa dependency eksternal sehingga aman langsung di-deploy di editor Dashboard. Jika editor meminta JavaScript murni, gunakan **Jalur B (Wrangler CLI)** agar TypeScript terkompilasi otomatis.
6. Klik **Deploy**.
7. Masuk ke tab **Settings → Bindings → Add → KV Namespace**:
   - **Variable name:** `ALERTS_KV` (harus huruf besar persis!)
   - **KV namespace:** pilih `ALERTS_KV` yang dibuat pada poin 2.
8. Masuk ke tab **Settings → Trigger Events → Cron Triggers → Add**:
   - Masukkan ekspresi Cron: **`* * * * *`** (berjalan setiap 1 menit).
   - Klik **Save**.

### Jalur B: Menggunakan Wrangler CLI (Direkomendasikan)

Pastikan Node.js sudah terpasang di komputer Anda, lalu jalankan perintah berikut dari root repositori `trawangan`:

```bash
cd workers/trawangan-alert-relay
npx wrangler login
npx wrangler kv namespace create ALERTS_KV
```

Perintah tersebut akan menampilkan `id` (dan tambahkan `preview_id` jika diminta). Buka file `workers/trawangan-alert-relay/wrangler.toml`, lalu ganti placeholder berikut:

```toml
[[kv_namespaces]]
binding = "ALERTS_KV"
id = "TEMPEL_ID_KV_ANDA_DI_SINI"
preview_id = "TEMPEL_PREVIEW_ID_KV_ANDA_DI_SINI"
```

Setelah itu deploy Worker:

```bash
npx wrangler deploy
```

Catat **Worker URL** yang muncul di akhir proses deploy, misalnya:

```text
https://trawangan-alert-relay.nama-anda.workers.dev
```

---

## Langkah 4: Isi Environment Secrets di Cloudflare

Jangan pernah menaruh URL webhook atau token bot secara polos di dalam file kode! Simpan sebagai **Secret** di Cloudflare.

Buat satu **Shared Secret** acak (minimal 16–32 karakter), contoh: `trw_2026_r4h4s1a_panjang_acak`.

### Via Cloudflare Dashboard
Buka Worker Anda → **Settings → Variables and Secrets → Add** (pilih tipe **Secret**):

| Nama Variable | Wajib? | Isi |
|---|---|---|
| `RELAY_SECRET` | **Wajib** | Shared Secret acak buatan Anda (akan ditempel juga di trawangan) |
| `BITUNIX_WEBHOOK_URL` | Disarankan | URL Bitunix Super Alert Webhook dari Langkah 1 |
| `BITUNIX_WEBHOOK_TEMPLATE` | Opsional | Template pesan kustom (`{{symbol}}`, `{{price}}`, `{{target}}`, `{{condition}}`, `{{label}}`, `{{time}}`) |
| `TELEGRAM_BOT_TOKEN` | Opsional | Token Bot Telegram dari `@BotFather` jika ingin backup notif Telegram |
| `TELEGRAM_CHAT_ID` | Opsional | Chat ID Telegram tujuan |

### Via Wrangler CLI

```bash
cd workers/trawangan-alert-relay
npx wrangler secret put RELAY_SECRET
npx wrangler secret put BITUNIX_WEBHOOK_URL

# Opsional jika juga ingin notifikasi Telegram saat laptop mati:
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
```

---

## Langkah 5: Hubungkan di trawangan Settings

1. Buka `trawangan` → klik ikon **Settings** → pilih tab **General**.
2. Gulir ke bagian **Cloud Alert Relay 24/7 (Opsional — Laptop Mati Tetap Aktif)**.
3. Isi kedua kolom berikut:
   - **Worker URL:** tempel URL Worker Anda (contoh: `https://trawangan-alert-relay.nama-anda.workers.dev`, wajib `https://`).
   - **Shared Secret:** tempel nilai `RELAY_SECRET` yang **sama persis** dengan di Cloudflare.
4. Aktifkan toggle **Cloud Alert Relay 24/7**.
5. Setelah aktif, setiap kali Anda menambah, mengubah, menjeda, atau menghapus **Price Alert horizontal**, `trawangan` otomatis menyinkronkannya ke Worker (dengan jeda debounce 1,5 detik). Status sinkronisasi terakhir akan terlihat pada badge di bawah tombol tes.

---

## Langkah 6: Verifikasi End-to-End

1. Di kartu **Cloud Alert Relay 24/7**, klik tombol **Tes Koneksi & Tes Bitunix**.
   - Aplikasi akan memanggil `GET /health` (verifikasi auth & status KV) lalu `POST /test` (mengirim notifikasi uji coba dari edge Cloudflare ke Bitunix Webhook / Telegram).
2. Pastikan muncul pesan sukses **`✓ Terhubung & tes terkirim!`** dan pop-up alert masuk ke **Bitunix Mobile App** (dan/atau Telegram) di HP Anda.
3. Buat satu **Price Alert horizontal** dengan kondisi `crossing_up` atau `crossing_down` di dekat harga pasar saat ini (ingat: Worker menerapkan aturan **baseline tick pertama** agar tidak terjadi false trigger — alert akan mengecek harga pertama sebagai patokan, lalu terpicu pada menit berikutnya saat harga benar-benar menembus target).
4. Tutup `trawangan` atau matikan laptop. Saat harga menembus level target, notifikasi tetap masuk ke HP Anda!
5. Saat `trawangan` dibuka kembali, aplikasi otomatis memanggil `GET /status` untuk menandai alert lokal yang sudah terpicu selama Anda offline.

---

## Langkah 7: Troubleshooting Umum

### 1. Error `401 Unauthorized` saat Tes Koneksi
- Nilai **Shared Secret** di `trawangan` tidak sama dengan secret **`RELAY_SECRET`** di Cloudflare (periksa apakah ada spasi ikut tersalin).
- Pastikan Anda menyimpan `RELAY_SECRET` di tab **Variables and Secrets**, lalu klik **Deploy** jika mengubah lewat Dashboard.

### 2. Error terkait `ALERTS_KV` / KV tidak ditemukan
- Periksa binding di Cloudflare Worker → **Settings → Bindings**. Nama variabel **wajib** `ALERTS_KV` (huruf besar semua, tanpa spasi).
- Jika memakai Wrangler CLI, pastikan `id` di `wrangler.toml` sudah diganti dari `REPLACE_WITH_KV_NAMESPACE_ID` ke ID asli dari `npx wrangler kv namespace create ALERTS_KV`.

### 3. Notifikasi Tes Berhasil, tapi Alert Tidak Jalan Saat Laptop Mati
- Pastikan **Cron Trigger** `* * * * *` sudah aktif di Cloudflare Worker → **Settings → Trigger Events**.
- Periksa `lastCronAt` lewat tombol **Tes Koneksi & Tes Bitunix**; nilai waktu Cron akan terbarui setiap 1 menit.
- Ingat batasan cakupan: **Trendline Alert** dan **Pine Script Alert** tidak dikirim ke Cloud Relay. Hanya **Price Alert horizontal** yang aktif (`active: true` dan `triggered: false`) yang dipantau di cloud.
- Untuk kondisi `crossing`, `crossing_up`, `crossing_down`, `above`, dan `below`, menit pertama hanya menetapkan **baseline harga**. Alert baru akan terpicu saat harga benar-benar menyeberangi target di menit berikutnya.

### 4. Error `POST /test` mengembalikan HTTP 400
- Artinya Worker belum menemukan `BITUNIX_WEBHOOK_URL` maupun pasangan `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`. Lengkapi minimal salah satu kanal di Cloudflare Secrets.

### 5. Apakah Ada Risiko Melebihi Batas Gratis Cloudflare (100.000 request/hari)?
- Sangat kecil. Cron berjalan 1 kali per menit = **1.440 eksekusi/hari**.
- Worker juga melakukan **deduplikasi query harga per `providerId:symbol`**, jadi 10 alert pada `BTCUSDT` di `binance` hanya mengambil 1 request harga per menit.
- Batas gratis KV write adalah 1.000 write/hari pada sebagian kuota lama — Worker hanya menulis ulang `relay:alerts` dan `relay:triggered` ketika ada alert yang benar-benar terpicu, dan jika suatu saat perlu lebih hemat lagi Anda dapat mengubah Cron menjadi `*/2 * * * *` (setiap 2 menit) atau `*/5 * * * *` (setiap 5 menit) di `wrangler.toml`.

### 6. Catatan Simbol `bitunix-cfd` (Forex/Emas/Indeks) & Timeout
- Worker memakai timeout **8 detik** (`AbortController`) untuk setiap pengambilan harga maupun pengiriman notifikasi agar Cron tidak menggantung.
- Untuk alert dengan `providerId: 'bitunix-cfd'`, Worker memanggil endpoint REST TradFi CFD Bitunix (`/b/cfd-kline/api/protected/v1/agg/realtime`) dan tidak pernah fallback ke endpoint Spot Crypto. Jika endpoint CFD tidak merespons valid atau dibatasi WAF Cloudflare, alert `bitunix-cfd` akan di-skip dengan aman dan pesan diagnostik dicatat pada log Cron Worker.

### 7. Keamanan & Privasi
- `bitunixWebhookUrl`, `telegramBotToken`, dan `cloudRelaySecret` **tidak pernah diekspos** ke MCP Bridge lokal (`trawangan://alerts/list` maupun tool `list_price_alerts`).
- Anda bisa memutar ulang (rotate) `RELAY_SECRET` kapan saja di Cloudflare Secrets lalu memperbaruinya di Settings `trawangan`.
