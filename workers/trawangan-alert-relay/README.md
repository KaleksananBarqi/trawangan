# trawangan-alert-relay (Cloudflare Worker 24/7)

Worker mandiri ber-nol dependency untuk memantau **Price Alert horizontal** `trawangan` setiap **1 menit** dari edge Cloudflare saat laptop mati, lalu mengirim notifikasi ke **Telegram Bot**.

Panduan ramah pemula langkah demi langkah tersedia di [`../../docs/guides/cloud-alert-relay-telegram.md`](../../docs/guides/cloud-alert-relay-telegram.md).

## Endpoint API

Seluruh endpoint HTTP (kecuali `OPTIONS`) wajib menyertakan header:

```text
Authorization: Bearer <RELAY_SECRET>
```

| Method | Path | Deskripsi |
|---|---|---|
| `GET` | `/health` | Cek status Worker, jumlah alert aktif, dan waktu Cron terakhir |
| `PUT` | `/alerts` | Sinkronisasi idempoten array horizontal `PriceAlert` aktif ke KV |
| `GET` | `/status` | Ambil daftar alert aktif & riwayat alert yang terpicu saat laptop mati |
| `POST` | `/test` | Kirim notifikasi uji coba ke Telegram dari edge Cloudflare |

## Environment Secrets

| Nama | Wajib | Keterangan |
|---|---|---|
| `RELAY_SECRET` | Ya | Secret acak untuk autentikasi dari `trawangan` desktop |
| `TELEGRAM_BOT_TOKEN` | Ya | Token bot Telegram dari `@BotFather` |
| `TELEGRAM_CHAT_ID` | Ya | Chat ID Telegram tujuan |

## Deploy via Cloudflare Dashboard (Tanpa Terminal)

Klik tombol **`Salin Kode Worker (.js)`** langsung di `trawangan → Pengaturan → Umum → Cloud Alert Relay 24/7` (isinya berasal dari `worker-dashboard.js`, JavaScript murni nol dependency), tempel di editor **Edit code** Worker kamu, lalu klik **Deploy**.

## Deploy via Wrangler CLI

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

## Catatan Sumber Harga `bitunix-cfd` & Timeout

- Setiap request harga dan pengiriman Telegram dibatasi timeout **8 detik** (`AbortController`) agar eksekusi Cron tidak menggantung.
- Untuk `providerId: 'bitunix-cfd'`, Worker memanggil endpoint REST TradFi CFD Bitunix (`https://api.bitunix.com/b/cfd-kline/api/protected/v1/agg/realtime`) dengan validasi envelope ganda (`code === '0'` dan `msg === 'SUCCESS'`). Worker **tidak pernah** jatuh ke endpoint Spot Crypto untuk simbol Forex/Gold seperti `XAUUSD`. Bila endpoint CFD mengembalikan error/envelope tidak valid/diblokir WAF, alert terkait di-skip dengan log diagnostik `console.warn`.
- Untuk simbol kripto tanpa `providerId` eksplisit: akhiran `.P` dipetakan ke `bitunix` (selaras dengan `alertService.ts`), selain itu default eksplisitnya `binance` khusus spot kripto umum. Sertakan `providerId` eksplisit untuk instrumen non-Binance (`bybit`, `okx`, `bitunix`, `bitunix-cfd`).

## Pengujian Unit Lokal

Dari root repositori `trawangan`:

```bash
npx tsx --test workers/trawangan-alert-relay/src/index.test.ts
```
