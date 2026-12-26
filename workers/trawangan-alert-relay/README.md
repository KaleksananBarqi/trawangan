# trawangan-alert-relay (Cloudflare Worker 24/7)

Worker mandiri ber-nol dependency untuk memantau **Price Alert horizontal** `trawangan` setiap **1 menit** dari edge Cloudflare saat laptop mati, lalu menembak notifikasi ke **Bitunix Super Alert Webhook** dan/atau **Telegram Bot**.

Panduan ramah pemula langkah demi langkah tersedia di [`../../docs/guides/cloud-alert-relay-bitunix.md`](../../docs/guides/cloud-alert-relay-bitunix.md).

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
| `POST` | `/test` | Kirim notifikasi uji coba ke Bitunix Webhook / Telegram dari edge |

## Environment Secrets

| Nama | Wajib | Keterangan |
|---|---|---|
| `RELAY_SECRET` | Ya | Secret acak untuk autentikasi dari Trawangan Desktop |
| `BITUNIX_WEBHOOK_URL` | Disarankan | URL Bitunix Super Alert Webhook (`https://...`) |
| `BITUNIX_WEBHOOK_TEMPLATE` | Opsional | Template JSON/teks (`{{symbol}}`, `{{price}}`, `{{target}}`, `{{condition}}`, `{{label}}`, `{{time}}`) |
| `TELEGRAM_BOT_TOKEN` | Opsional | Token bot Telegram dari `@BotFather` |
| `TELEGRAM_CHAT_ID` | Opsional | Chat ID Telegram tujuan |

## Deploy via Wrangler CLI

```bash
cd workers/trawangan-alert-relay
npx wrangler login
npx wrangler kv namespace create ALERTS_KV
# Salin id & preview_id ke wrangler.toml
npx wrangler secret put RELAY_SECRET
npx wrangler secret put BITUNIX_WEBHOOK_URL
npx wrangler deploy
```

## Pengujian Unit Lokal

Dari root repositori `trawangan`:

```bash
npx tsx --test workers/trawangan-alert-relay/src/index.test.ts
```
