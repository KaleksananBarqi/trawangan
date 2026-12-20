# 0035. Rembug: In-App AI Chat, Custom LLM Hub, and Decoupled Mutation Policy

## Status
Diterima (*Accepted*), 19 Desember 2026.

## Konteks
Sejak `v0.73.0`, `trawangan` telah memiliki `Local MCP Bridge` ([ADR-0034](./0034-local-mcp-bridge-and-read-only-context-isolation.md)) untuk menghubungkan agen AI eksternal ke terminal charting. Pengguna membutuhkan pasangan internalnya langsung di dalam aplikasi: ruang diskusi AI yang bebas konektivitas (*Bring Your Own Model / Bring Your Own Key*) ke provider LLM lokal (Ollama, LM Studio, llama.cpp, vLLM) maupun cloud (OpenAI, Anthropic, Gemini, OpenRouter, DeepSeek, Groq, Custom URL) tanpa paywall, tanpa server perantara, dan tanpa telemetri.

Desain ini harus mematuhi tiga pagar arsitektur utama `trawangan`:
1. **`ADR-0003` (Ringan & Tanpa Bloat):** Ukuran biner rilis `v0.73.0` tercatat **17 MB** dari batas keras **20 MB**, dengan ambang **150 KB** per penambahan dependensi.
2. **`ADR-0031` (Isolasi Eksekusi):** Pemisahan mutlak dari `Opt-In Execution Bridge` dan `Manual Order Ticket` — AI tidak boleh mengeksekusi order broker atau membaca kredensial broker.
3. **`ADR-0029` & `DESIGN.md` (`Neo-Quant Tonal Shell`):** Aman di 37 preset tema (gelap & terang), tiga bahasa (`jv`, `id`, `en`), tanpa em dash maupun buzzword AI generik.

Rujukan lengkap: [riset pra-implementasi](../research/2026-12-19-in-app-ai-chat-custom-llm.md) dan [GLOSSARY.md](../../GLOSSARY.md).

## Keputusan Arsitektur

1. **Identitas Domain, Visibilitas Dock, & `Rembug Persona` Ortogonal (Q1, Q2, Q8, Q15)**:
   - Fitur dan tab kanonikal bernama **`Rembug`** (`ꦫꦼꦩ꧀ꦧꦸꦒ꧀`), selalu terlihat di `Right Dock Rail` (host panel *keep-mounted* default `380px`, rentang `320px–720px`) dengan *empty state* panduan setup ringkas dan nol proses latar saat idle.
   - **`Rembug Persona`** berdiri ortogonal terhadap `LLM Profile` (mengganti model lokal ↔ cloud di tengah thread tidak mengubah persona aktif) dan terpisah dari **8 `/slash` commands** (`/analyze`, `/review-plan`, `/audit-strategy`, `/macro-risk`, `/review-pine`, `/visual-audit`, `/annotate`, `/build-plan`).
   - Lima persona bawaan (*built-in*, terlokalisasi `jv`/`id`/`en` di kode): **`Kresna`** *(default — ahli strategi & kusir non-eksekutor)*, **`Titen`** *(analis empiris, quant, & Pine)*, **`Bedah`** *(auditor forensik & post-mortem)*, **`Cangkruk`** *(teman diskusi santai Arekan)*, dan **`Bagong`** *(devil's advocate blak-blakan)*. Pengguna dapat membuat *Custom Persona* atau mem-*fork* persona bawaan ke tabel `ai_personas`.

2. **Rust Core In-Process Runtime, 3 Wire Protocols, & Zero-Bloat Frontend (Q7, Q16)**:
   - HTTP client, parser SSE (`reqwest::Response::chunk()`), dan tool-calling loop berjalan di Rust Core (`src-tauri/src/ai/`) lalu dialirkan berurutan ke Svelte 5 via `tauri::ipc::Channel` (bebas blokir CORS WebView, API Key tidak pernah keluar ke konteks JavaScript).
   - Memakai ulang 100% *in-process* atas 27 fungsi tool dan 8 prompt di `src-tauri/src/mcp/data.rs` (definisi `JsonSchema` diekstrak ke `src-tauri/src/mcp/catalog.rs` sebagai *single source of truth*, tanpa melewati loopback HTTP `47840`).
   - Mendukung **3 wire protocol native** untuk menjangkau ~99% ekosistem LLM: **OpenAI-Compatible** (`/chat/completions` + akumulasi `delta.tool_calls` per `index` + fallback 1x tanpa `stream_options`), **Anthropic Messages** (`/v1/messages` + `cache_control: {"type": "ephemeral"}` aktif bawaan pada `tools` dan `system`), dan **Google Gemini Native** (`:streamGenerateContent?alt=sse` + *JSON Schema sanitizer*).
   - Blok *thinking* (`reasoning_content`) ditampilkan secara *collapsible* (terbuka saat berpikir, otomatis terlipat begitu jawaban utama mulai mengalir) dan disimpan di `ai_messages` untuk kompatibilitas multi-turn tool calling (mis. DeepSeek).
   - Frontend memakai parser Markdown AST internal ringan XSS-safe (`< 15 KB`, tanpa `innerHTML` mentah, **0 paket npm baru**).

3. **Keamanan Kredensial (`chacha20poly1305` + Keyfile) & Transport Endpoint Custom (Q5, Q13)**:
   - Menambahkan satu crate AEAD teraudit sangat ringan **`chacha20poly1305`** (`< 40 KB`, jauh di bawah ambang `150 KB` `ADR-0003 §4`) dipadukan master key acak 256-bit via `getrandom` di `<app_data_dir>/.vault-key` (`chmod 0600`) dan nonce CSPRNG per record. Mekanisme diekstrak ke `src-tauri/src/crypto_vault.rs` agar dapat dipakai ulang bersama `broker_bridge` di masa mendatang.
   - Saat dikirim ke WebView, API Key selalu disamarkan (`sk-••••abcd`).
   - Transport `http://` diizinkan tanpa hambatan untuk loopback (`127.0.0.1`, `localhost`, `::1`) dan subnet LAN privat (`10.x`, `172.16–31.x`, `192.168.x`) dengan lencana `LOCAL`. Untuk host publik non-TLS (`http://`), wajib tampil peringatan keamanan eksplisit dan konfirmasi sadar pengguna sebelum menyimpan atau mengirim API Key.

4. **Skema SQLite v6 Terisolasi & Thread Global Lintas Workspace (Q6, Q11, Q13, Q15)**:
   - Migrasi `CURRENT_SCHEMA_VERSION = 6` menambahkan 4 tabel: `ai_profiles`, `ai_personas`, `ai_threads` (global lintas workspace dengan `profile_id`, `persona_id`, `mutation_mode`, `symbol_hint`, `timeframe_hint`), dan `ai_messages`.
   - Seluruh tabel `ai_*` dan berkas `.vault-key` diblokir mutlak dari akses `Local MCP Bridge` serta dikecualikan dari ekspor/impor `SavedWorkspace`.

5. **`Rembug Mutation Policy` Independen & `AI-Authored Annotation` (Q3, Q4, Q9, Q13)**:
   - `Rembug Mutation Policy` (`Read-Only`, `Ask Before Mutate`, `Autonomous`) terpisah sepenuhnya dari `MCP Mutation Gate` (`ADR-0034`) lewat parameterisasi `ToolCallerPolicy { allow_mutations, source_tag }` di `mcp/data.rs`.
   - V1 (Fase 1) beroperasi murni `Read-Only` secara jujur di UI. Mulai Fase 2, mode default adalah **`Ask Before Mutate`** dengan **1 kartu konfirmasi batch inline** untuk seluruh 11 mutating tools (termasuk navigasi `focus_chart_symbol`/`set_chart_viewport`) dan eskalasi *"Izinkan untuk thread ini"* yang terbatas pada thread aktif saja.
   - Kepemilikan anotasi dipisahkan per sumber (`source: 'mcp'` / `[MCP]` vs `source: 'chat'` / `[Rembug]`) di bawah konsep payung **`AI-Authored Annotation`**, melindungi 100% coretan manual trader sekaligus tetap mendukung pembersihan terpisah maupun serentak.
   - Batas eksekusi di sisi Rust: hard cap **`8` iterasi tool-call per turn**, timeout **`10 detik`** per tool, rate limit **`30 aksi mutasi/menit`** independen dari `Local MCP Bridge`, pembatalan instan via `CancellationToken` (tombol Stop), dan **nol tool eksekusi order broker/MT5** (`ADR-0031`).

6. **Dynamic Toolset Profiles, Vision Privasi, *Actionable Cards*, & Pemisahan UI (Q10, Q11, Q12, Q14)**:
   - Default *Dynamic Toolset Profile*: preset **Lokal** → `Core Read-Only` (8 tool inti); preset **Cloud** → `Full Read-Only` (16 tool di V1, lalu `Full + Mutations` di Fase 2 saat mode bukan `Read-Only`). Fallback *Context Injection* otomatis aktif untuk `supportsTools: false`; *Auto-Context Pill* default ON dengan toggle per pesan.
   - Vision (Fase 2): mendukung `capture_chart_snapshot` mode **`clean` default** (tanpa `Trader Profile Attribution` dan `Security Watermark`) serta paste/upload gambar manual (PNG/JPEG/WebP, maks. `2 MB`). Blob base64 penuh tidak disimpan di SQLite `ai_messages`, dan gambar turn lama otomatis dipangkas menjadi placeholder teks di konteks API.
   - *Actionable Cards* non-destruktif: blok plan → **"Pratinjau di Tab Plan"** via `Deterministic Trading Plan Ingestion` ke `Docked Thesis Preview` (tanpa auto-plot/auto-vault); blok Pine → **"Buka di Pine Editor"** sebagai draf/tab baru; nol pintasan ke `Manual Order Ticket`.
   - Pemisahan permukaan UI: CRUD profil, API key, preset 1-klik, test koneksi, model discovery, dan editor *Custom Persona* berada di `Settings → Rembug` (`SettingsModal.svelte`); panel dock kanan tetap fokus pada switcher cepat, daftar thread, dan percakapan.

7. **Strategi Pengiriman Bertahap 3 Fase (Q7)**:
   - Skema SQLite v6 dan batas modul dirancang utuh sejak awal.
   - **V1 (Fase 1):** Fondasi Custom LLM Hub 3 protokol, 16 read-only tools + context injection, 5 persona bawaan, UI dock *keep-mounted*, dan Markdown AST.
   - **Fase 2:** Vision snapshot/upload, 8 `/slash` commands, mutasi kanvas `Ask Before Mutate`/`Autonomous`, `AI-Authored Annotation` (`'chat'`), dan *Actionable Cards*.
   - **Fase 3:** Pencarian/ekspor thread ke Markdown, indikator estimasi token & cache hit rate (`usage`), serta optimasi *Dynamic Toolset Profiles*.

## Alternatif yang Ditolak
- **`fetch` langsung dari WebView + SDK LLM/Markdown npm:** Ditolak karena rawan blokir CORS endpoint lokal, membuka API Key ke memori JavaScript, menambah ukuran bundle, dan risiko XSS dari renderer HTML mentah.
- **OS Keyring native (`keyring` crate) sebagai penyimpanan utama:** Ditolak karena kerap bermasalah pada distribusi Linux AppImage/headless tanpa daemon Secret Service aktif.
- **Memakai ulang XOR-SHA256 non-AEAD milik `broker_bridge`:** Ditolak karena kunci diturunkan secara deterministik dari `HOSTNAME + USER` dan tidak memiliki autentikasi cipher.
- **Menyatukan sakelar mutasi `Rembug` dengan `MCP Mutation Gate`:** Ditolak karena memaksa pengguna menyalakan atau mengubah konfigurasi agen eksternal hanya untuk memakai AI Chat internal.
- **Mengikat `system_prompt` persona ke `ai_profiles`:** Ditolak karena memutus konsistensi persona saat pengguna berpindah model lokal ↔ cloud di tengah thread.
- **Menyimpan blob base64 gambar penuh di SQLite `ai_messages`:** Ditolak karena mempercepat pembengkakan basis data dan memboroskan kuota token saat riwayat dikirim ulang.

## Konsekuensi
- Ukuran biner rilis (`cargo build --release`) wajib selalu diverifikasi agar tetap `<= 20 MB` (`ADR-0003 §3`).
- `broker_bridge` ke depannya dapat dimigrasikan ke `src-tauri/src/crypto_vault.rs` (`chacha20poly1305`) secara *backward-compatible*.
- Seluruh copy UI `Rembug` wajib mematuhi `DESIGN.md` (nol em dash, nol buzzword AI, aman di 37 preset tema, 3 bahasa `jv`/`id`/`en`).

## Amandemen Fase 2 (19 Desember 2026) — Multimodal Vision, Slash Workflows, Mutasi Terkontrol, & Actionable Cards
Memperluas `Rembug` dari mode murni `Read-Only` V1 ke kolaborasi visual, alur kerja `/slash`, dan mutasi ruang kerja terkontrol dengan menjaga penuh batas `ADR-0003` dan `ADR-0031`:

1. ***In-Flight Pause* `Ask Before Mutate` (`oneshot` + `CancellationToken` + Timeout 10 Menit) & Kontrol Granular (Q1, Q2, Q8):**
   - Saat LLM mengajukan satu atau lebih aksi mutasi di mode `Ask Before Mutate`, `tool_loop` mengirim event `MutationApprovalRequired { batchId, actions }` melalui `tauri::ipc::Channel`, lalu menunggu di `tokio::select!` pada `oneshot::Receiver` dan `CancellationToken` dengan batas tunggu **10 menit** (otomatis batal instan bila tombol Stop ditekan, thread dihapus, atau pesan baru dikirim).
   - Kartu konfirmasi batch inline menyediakan **checkbox per item** (default semua tercentang) beserta tombol *Jalankan*, *Tolak Semua*, dan *Izinkan Otonom di Thread Ini*. Aksi yang ditolak atau tidak dicentang dikembalikan ke LLM sebagai `{ "rejectedByUser": true }` agar alur percakapan tetap utuh.

2. **Isolasi Silang `AI-Authored Annotation` (`'chat'` vs `'mcp'`) (Q3):**
   - `Rembug` hanya boleh memodifikasi atau menghapus coretan dan alert bertanda `source: 'chat'` / `[Rembug]` (kuota terpisah maks. `10` alert aktif `[Rembug]` dan rate limit terpisah `30 aksi/menit`); tidak dapat menyentuh karya `Local MCP Bridge` (`'mcp'`/`[MCP]`) maupun coretan manual trader.
   - UI terminal (toast pasca-mutasi dan Object Tree) menyediakan dua aksi pembersihan: **"Bersihkan Coretan Rembug"** dan **"Bersihkan Semua AI (MCP + Rembug)"**.

3. **Multimodal Vision Privasi & Thumbnail Lokal Non-SQLite (Q4):**
   - Mendukung tombol **"Lampirkan Chart"** (`capture_chart_snapshot` mode `clean` default) serta paste/upload gambar manual (`PNG`/`JPEG`/`WebP`), dibatasi maksimal **`3` gambar per pesan** (`<= 2 MB` per file, total `<= 4 MB`).
   - Thumbnail ringan (lebar maks. `240px`, `< 25 KB`) disimpan di `<app_data_dir>/rembug_thumbs/<thread_id>/` dan otomatis terhapus bersama thread (nol blob base64 di SQLite `ai_messages`); gambar turn lama selalu dipangkas menjadi placeholder teks di payload API.
   - Jika profil LLM aktif bertanda `supportsVision: false`, tombol lampiran tetap terlihat tetapi menampilkan peringatan non-intrusif agar pengguna mengaktifkan *Supports Vision* atau beralih profil sebelum mengirim.

4. **8 Built-In + Custom `Rembug Slash Command` (Q5, Q5b):**
   - 8 prompt MCP diekstrak ke `src-tauri/src/mcp/prompts.rs` sebagai *single source of truth* (`/analyze`, `/review-plan`, `/audit-strategy`, `/macro-risk`, `/review-pine`, `/visual-audit`, `/annotate`, `/build-plan`).
   - Migrasi SQLite `CURRENT_SCHEMA_VERSION = 7` menambahkan tabel `ai_commands` (simetris dengan `ai_personas`: proteksi anti-overwrite 8 slug built-in, dukungan *fork*, placeholder `{{input}}`) beserta sub-tab `Commands` di `Settings → Rembug`.
   - Composer menyediakan autocomplete `/` (`↑`/`↓`, `Enter`/`Tab`, `Esc`). Khusus `/visual-audit`, otomatis melampirkan snapshot chart `clean` bila profil mendukung vision dan belum ada lampiran; `/annotate` dan `/build-plan` memberi catatan ringan bila thread masih di mode `Read-Only`.

5. ***Actionable Cards* Non-Destruktif (`Plan` & `PineEditor`) (Q6):**
   - Setelah streaming selesai, respons assistant dievaluasi secara deterministik lewat `Deterministic Trading Plan Ingestion` (`planParserService`): jika valid, tampilkan kartu ringkas dengan tombol **"Pratinjau di Tab Plan"** menuju `Docked Thesis Preview` (tanpa auto-plot dan tanpa menyentuh `Trade Plan Vault`).
   - Setiap blok kode `pine`/`pinescript` (atau `//@version=`) menampilkan tombol **"Buka di Pine Editor"** (draf baru aman tanpa menimpa skrip aktif) dan **"Uji Dry-Run"** (`validate_pine_script`). Tetap nol pintasan ke `Manual Order Ticket` (`ADR-0031`).

6. **Switcher 3 Mode di Header & Interaksi `toolsetProfile` (Q7):**
   - Header `RembugTab` mengganti lencana `RO` dengan switcher 3 mode per thread (`Read-Only`, `Ask Before Mutate` [default Fase 2], `Autonomous`) ditambah pengaturan default global di `Settings → Rembug`.
   - Profil `No Tools` tetap mengirim 0 tool; `Core Read-Only` dan `Full Read-Only` otomatis membuka 11 mutating tools ketika thread berada di mode `Ask Before Mutate` atau `Autonomous`.

## Amandemen Fase 3 (20 Desember 2026) — Pencarian & Ekspor Markdown, Metrik Token/Cache, Dynamic Toolset Lokal, & Context Budget Guard
Menyelesaikan pilar terakhir `Rembug` dengan menjaga kepatuhan penuh terhadap `ADR-0003` (nol crate baru, nol paket npm baru, biner tetap `<= 20 MB`), `ADR-0031` (nol eksekusi order broker), dan `DESIGN.md`:

1. **Pencarian Riwayat Thread Ringan (Q1):**
   - Query Rust `ai_search_threads` memakai SQLite `LIKE` (*case-insensitive*) lintas `ai_threads.title`, `ai_threads.symbol_hint`, dan `ai_messages.content`, mengembalikan daftar thread cocok beserta *snippet* singkat (~90 karakter).
   - Dipicu dengan debounce `200ms` di `ThreadDrawer`, tanpa tabel virtual FTS5 dan tanpa trigger sinkronisasi agar skema SQLite tetap ringkas dan ukuran biner tidak bertambah.

2. **Ekspor Thread ke Markdown via `rfd` & Clipboard (Q2, Q9):**
   - Command Rust `ai_export_thread_markdown` merender thread menjadi dokumen Markdown berisi YAML frontmatter (`title`, `symbol`, `timeframe`, `persona`, `model`, `exported_at`), urutan pesan User dan Assistant, blok *thinking* (`reasoning_content`) serta ringkasan *tool calls* terlipat di dalam tag `<details>`, dan metadata teks ringan untuk lampiran gambar (tanpa blob base64 mentah).
   - Penulisan berkas `.md` memakai native Save File Dialog lewat crate `rfd = "0.15"` yang sudah terpasang di `Cargo.toml` (default nama `rembug-<symbol>-<slug>-<YYYY-MM-DD>.md`), ditambah aksi **Salin Markdown** ke clipboard.

3. **Permukaan Metrik Token, Cache Hit Rate, & Estimasi Konteks (Q3, Q4):**
   - Migrasi SQLite `CURRENT_SCHEMA_VERSION = 8` menambahkan kolom opsional `context_window INTEGER` pada `ai_profiles` dengan default cerdas per preset (Ollama/LM Studio/llama.cpp `16384`, Groq `32768`, OpenAI/DeepSeek/OpenRouter `128000`, Anthropic `200000`, Gemini `1000000`).
   - Footer mikro pada `MessageBubble` assistant menampilkan `in X · out Y` dan lencana hijau tipis `cache Z%` bila `cachedTokens > 0`.
   - Pill konteks di composer `RembugTab` menampilkan rasio konteks aktif terhadap `context_window` (mis. `4.2K / 16K`) dengan tooltip/popover rincian akumulasi token dan cache thread, berubah ke aksen peringatan lembut saat `>= 80%`.
   - Estimator lokal ringan (`ceil(chars / 4)` + bobot tetap schema tool dan gambar, ditandai prefiks `~`) dipakai sebagai fallback saat provider lokal tidak mengembalikan `usage` maupun untuk estimasi pra-kirim.

4. **Penyempurnaan *Dynamic Toolset Profiles* & *Context Budget Guard* untuk Model Lokal 8K–16K (Q5, Q6):**
   - Saat profil memakai `Core Read-Only` dan thread berada di mode `Ask Before Mutate` atau `Autonomous`, hanya **5 mutating tools inti kanvas** yang ditambahkan (`add_chart_drawings`, `update_chart_drawing`, `remove_chart_drawings`, `create_trading_plan`, `create_price_alert` -> total `13` tool, bukan `19`), menghemat ~35% beban token schema bagi model lokal. `Full Read-Only` dan `Full + Mutations` tetap membuka seluruh 11 mutating tools.
   - Mode **Compact Tool Schema** aktif otomatis saat `context_window <= 16384` (memangkas deskripsi panjang properti JSON Schema sambil mempertahankan nama parameter, tipe, enum, dan `required`). `Settings → Rembug` menampilkan pratinjau jumlah tool aktif beserta estimasi beban token schema-nya.
   - ***Context Budget Guard* Non-Destruktif:** Jika payload turn melebihi `75%` dari `context_window` profil, Rust `tool_loop` memadatkan `tool_results` turn lama menjadi ringkasan singkat dan bila perlu menerapkan *sliding window* atas pasangan pesan tertua tanpa menghapus riwayat di SQLite, disertai event `AiStreamEvent::ContextCompacted` agar UI menampilkan catatan halus satu baris.

5. **Utilitas Percakapan (`Salin Pesan` & `Ulangi / Regenerate`) (Q7, Q8):**
   - Setiap pesan assistant memiliki tombol **Salin Pesan**; pesan assistant terakhir memiliki tombol **Ulangi (Regenerate)** yang menghapus jawaban terakhir di SQLite lalu menjalankan ulang turn menggunakan profil LLM, persona, dan mode mutasi yang aktif saat ini di header.
   - Jika pesan user terakhir dulunya menyertakan lampiran gambar (base64 penuh tidak disimpan di SQLite), regenerasi memakai isi teksnya saja dengan catatan singkat agar tetap deterministik.
