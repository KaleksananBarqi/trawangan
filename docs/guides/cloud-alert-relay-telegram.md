# Panduan Pemula (Klik per Klik): Alert Telegram 24/7 di Cloudflare Gratis

Dengan panduan ini, **notifikasi Price Alert `trawangan` tetap masuk ke Telegram HP kamu meskipun aplikasi ditutup dan laptop dimatikan**. Tidak perlu bisa coding, tidak perlu pakai terminal, dan tidak perlu kartu kredit (±10 menit).

---

## Pahami Dulu Bedanya (1 Menit)

| Pilihan | Kapan notifikasi masuk HP? | Perlu Cloudflare? |
|---|---|---|
| **A. Telegram / Discord di `trawangan` saja** | Hanya saat laptop & `trawangan` menyala | **Tidak perlu.** Cukup Langkah 1 |
| **B. + Cloud Alert Relay 24/7** | Tetap menyala **meski laptop mati** (dicek tiap 1 menit oleh Cloudflare) | **Ya** (ikuti Langkah 1 sampai 7) |

Analoginya sederhana: **Cloudflare Worker** itu seperti "penjaga malam gratis" yang hidup 24 jam di internet. Saat laptop kamu mati, dialah yang tiap 1 menit mengecek harga koin, lalu mengirim pesan ke bot Telegram HP kamu kalau harga menembus target.

> **Batasan Cloud Relay 24/7:** Khusus memantau **Price Alert garis horizontal** (`crossing`, `crossing_up`, `crossing_down`, `above`, `below`, `greater_than`, `less_than`). Alert Trendline & Pine Script tetap berjalan lokal saat `trawangan` terbuka.

---

## Langkah 1: Siapkan Bot Telegram (Token + Chat ID)

1. Buka Telegram, cari **`@BotFather`** (ada centang biru).
2. Kirim perintah `/newbot`, lalu ikuti petunjuk untuk memberi nama bot dan username (harus berakhiran `bot`).
3. Kamu akan menerima **Bot Token** (contoh bentuk: `123456789:AAH...`). Simpan token ini.
4. Buka chat dengan bot barumu lalu klik **Start** (wajib agar bot boleh mengirim pesan ke kamu!).
5. Untuk mendapatkan **Chat ID**, cari bot **`@userinfobot`** di Telegram → klik **Start** → salin angka **Id** kamu (contoh: `1256933697`).
6. *(Opsional)* Uji dulu di `trawangan → Pengaturan (⚙️) → Umum → Notifikasi Bot Telegram`, lalu klik **Tes Telegram**.
   - *Tips:* di Telegram HP, atur **nada dering khusus** untuk chat bot alert ini agar bunyinya seperti alarm trading.

> Kalau kamu **tidak butuh** notif saat laptop mati, **sudah cukup sampai sini!**  
> Kalau mau **tetap dapat notif saat laptop mati**, lanjut ke **Langkah 2**.

---

## Langkah 2: Bikin Akun Cloudflare Gratis (2 Menit)

1. Buka [https://dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).
2. Isi **Email** dan **Password** → klik **Create Account**.
3. Verifikasi email kamu lewat tautan yang dikirim Cloudflare.
4. Jika muncul tawaran paket berbayar atau "Add a domain", **abaikan saja** (Workers Free Tier gratis tanpa domain & tanpa kartu kredit).

---

## Langkah 3: Bikin Tempat Penyimpanan Alert (`ALERTS_KV`)

1. Di menu sebelah **kiri** Cloudflare Dashboard, klik **Storage & Databases → KV** *(tampilan lama: **Workers & Pages → KV**)*.
2. Klik tombol **Create** (atau **Create a namespace**).
3. Ketik **Namespace Name** persis seperti ini:
   ```text
   ALERTS_KV
   ```
   *(Huruf besar semua, pakai garis bawah `_`, tanpa spasi.)*
4. Klik **Add** / **Create**.

---

## Langkah 4: Bikin Worker & Tempel Kodenya dari `trawangan`

1. Di menu sebelah **kiri**, klik **Compute (Workers) → Workers & Pages** *(tampilan lama: **Workers & Pages**)*.
2. Klik **Create** → tab **Workers** → **Create Worker** (atau **Start with Hello World!**).
3. Beri nama Worker, misalnya:
   ```text
   trawangan-alert-relay
   ```
4. Klik **Deploy** (biarkan kode contoh bawaannya dulu).
5. Klik tombol **Edit code** di pojok kanan atas.
6. Klik di dalam kotak kode → tekan **`Ctrl+A`** lalu **`Backspace`** sampai kosong.
7. Buka aplikasi **`trawangan` → Pengaturan (⚙️) → Umum → kartu Cloud Alert Relay 24/7** → klik tombol **`Salin Kode Worker (.js)`** *(tidak perlu buka repo atau GitHub!)*.
8. Kembali ke browser Cloudflare (**Edit code**), klik di dalam kotak kosong → tekan **`Ctrl+V`**.
9. Klik tombol **Deploy** di pojok kanan atas.
10. Setelah sukses, klik **← Back** untuk kembali ke halaman pengaturan Worker kamu.

---

## Langkah 5: Sambungkan KV, Cron 1 Menit, dan Secret

Masih di halaman Worker kamu, klik tab **Settings** di bagian atas.

### 5A. Sambungkan `ALERTS_KV` (Bindings)
1. Klik **Bindings** → **Add binding** → pilih **KV namespace**.
2. **Variable name:** ketik persis **`ALERTS_KV`**.
3. **KV namespace:** pilih **`ALERTS_KV`** dari daftar dropdown.
4. Klik **Add binding** / **Save**.

### 5B. Aktifkan Pengecekan Tiap 1 Menit (Cron Triggers)
1. Klik **Trigger Events** (atau **Triggers**) → bagian **Cron Triggers** → klik **Add Cron Trigger**.
2. Masukkan ekspresi **persis** 5 bintang dipisah spasi:
   ```text
   * * * * *
   ```
3. Klik **Add trigger** / **Save**.

### 5C. Isi Secret (Variables and Secrets)
1. Buat satu **Shared Secret** acak milikmu sendiri (minimal 16 karakter, contoh: `trw-pribadi-849201-xkcd`) dan catat.
2. Klik **Variables and Secrets** → **Add**.
3. Untuk ketiga baris di bawah, **pilih Type = `Secret`**:

| Variable name (persis) | Value |
|---|---|
| `RELAY_SECRET` | Kata sandi rahasia buatan kamu (dipakai lagi di Langkah 6) |
| `TELEGRAM_BOT_TOKEN` | Token bot dari `@BotFather` (Langkah 1) |
| `TELEGRAM_CHAT_ID` | Angka Chat ID Telegram kamu (Langkah 1) |

4. Pastikan menekan **Save / Deploy** jika muncul tombol konfirmasi.

### 5D. Salin URL Worker Kamu
Di tab **Overview** (atau **Settings → Domains & Routes**), salin URL Worker kamu, bentuknya:
```text
https://trawangan-alert-relay.nama-subdomain-kamu.workers.dev
```

---

## Langkah 6: Hubungkan ke `trawangan`

1. Buka **`trawangan` → Pengaturan (⚙️) → Umum → Cloud Alert Relay 24/7**.
2. Isi:
   - **Worker URL:** tempel URL `https://...workers.dev` dari Langkah 5D.
   - **Shared Secret:** tempel nilai **`RELAY_SECRET`** yang **sama persis** dengan Langkah 5C.
3. Aktifkan sakelar **Cloud Alert Relay 24/7**.
4. Klik **Tes Koneksi & Tes Telegram**.

### Tanda Berhasil ✅
- Muncul pesan hijau: **`✓ Terhubung & tes terkirim!`**
- Pesan tes masuk ke **Telegram HP kamu**!

---

## Langkah 7: Cara Memakai & Tes Laptop Mati

1. Buat satu **Price Alert garis horizontal** (`crossing_up` atau `crossing_down`).
2. Tunggu ±2 detik sampai badge Settings menunjukkan **`Tersinkron`**.
3. **Menit pertama adalah baseline:** untuk kondisi `crossing` / `crossing_up` / `crossing_down` / `above` / `below`, pengecekan pertama menetapkan patokan harga awal agar tidak ada *false trigger*. Alert terpicu saat harga benar-benar menyeberangi target di menit berikutnya.
4. Tutup `trawangan` / matikan laptop — saat harga tembus target, notif tetap masuk Telegram HP.
5. Saat `trawangan` dibuka kembali, status alert yang sudah terpicu saat offline otomatis disinkronkan.

---

## Troubleshooting Umum

| Gejala / Error | Penyebab | Solusi |
|---|---|---|
| **Error `401 Unauthorized`** | `Shared Secret` di `trawangan` beda dengan `RELAY_SECRET` di Cloudflare (atau ada spasi ikut tersalin) | Periksa ulang `Settings → Variables and Secrets → RELAY_SECRET`, pastikan sama persis lalu klik Save/Deploy |
| **Error `ALERTS_KV` tidak ditemukan** | Lupa binding KV atau salah eja | Buka `Settings → Bindings`, pastikan ada KV Namespace dengan Variable name persis `ALERTS_KV` |
| **Error `HTTP 400` saat Tes** | `TELEGRAM_BOT_TOKEN` atau `TELEGRAM_CHAT_ID` belum diisi di Cloudflare Secrets | Lengkapi keduanya (bertipe **Secret**), lalu Deploy |
| **Tes masuk, tapi alert tidak pernah jalan saat laptop mati** | Cron Trigger belum dipasang | Buka `Settings → Trigger Events → Cron Triggers`, pastikan ada `* * * * *` |
| **Simbol `bitunix-cfd` (Forex/Emas) tidak bunyi** | Endpoint CFD publik bisa dibatasi WAF | Worker memakai timeout 8 detik dan tidak fallback ke Spot Crypto; alert CFD yang gagal dibaca akan dilewati otomatis |
| **Takut lewat kuota gratis Cloudflare** | Aman | Cron 1 menit = 1.440 eksekusi/hari (batas gratis 100.000/hari). Bisa dihemat ke `*/2 * * * *` jika perlu |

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

### Keamanan
- `telegramBotToken`, `discordWebhookUrl`, dan `cloudRelaySecret` **tidak pernah dibocorkan** ke MCP Bridge lokal (`trawangan://alerts/list` maupun `list_price_alerts`).
- Kamu bebas memutar ulang (rotate) `RELAY_SECRET` kapan saja di Cloudflare Secrets lalu memperbaruinya di Settings `trawangan`.
