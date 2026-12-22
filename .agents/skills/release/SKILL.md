---
name: release
description: Release automation workflow for Trawangan. Triggers on requests to release, publish a new version, bump version, write changelog, tag, or push a release.
---

# Trawangan Release Workflow

Workflow deterministik untuk merilis versi baru **trawangan** dari integrasi issue tertutup hingga verifikasi CI/CD multi-platform dan pencatatan Second Brain.

---

## 🎯 Completion Criteria (Gerbang Penyelesaian)
Alur rilis dianggap **SELESAI** jika dan hanya jika:
1. Working tree bersih dan cabang `main` tersinkronisasi penuh dengan upstream GitHub (serta branch integrasi fitur sudah di-merge jika ada).
2. Seluruh berkas manifes versi terverifikasi sinkron pada versi SemVer target.
3. `CHANGELOG.md` memuat seksi rilis baru (Keep a Changelog), mencantumkan nomor issue tertutup serta kredit `@username` komunitas Threads, dan tervalidasi via skrip ekstraksi.
4. Gerbang pengujian lolos 100% (`npm test`, `npm run check`, `npx tsc --noEmit`, `cargo check`, dan `cargo test`).
5. Git commit dan annotated git tag `v<version>` terbentuk.
6. Branch `main` dan git tag berhasil di-push ke `origin`.
7. Workflow `release.yml` berstatus `success` dan seluruh aset resmi terkonfirmasi lengkap pada GitHub Release (Windows `.exe`/`.msi`, macOS `.dmg`/`.app.tar.gz`, Linux `.AppImage`/`.deb`/`.rpm`/`.pkg.tar.zst`, `PKGBUILD`, `default.SRCINFO`, `latest.json`, `SHA256SUMS.txt`). Jika GitHub Actions gagal/dinonaktifkan di luar kendali repo (mis. `HTTP 422: Actions has been disabled for this user.`), jalankan **Langkah 6B (Fallback Build Lokal)**.
8. Catatan rilis otomatis tersimpan di Obsidian via MCP `obsidian_dev_vault`.

---

## 📋 Langkah-Langkah Eksekusi

### Langkah 0: Pre-Flight Git & Branch Synchronization
1. Pastikan working tree bersih dari uncommitted diff (`git status`). Jika ada perubahan dokumentasi/triage sementara, rapikan atau commit lebih dulu.
2. Pastikan berada di `main`, tarik pembaruan upstream bila ada, dan merge branch integrasi bila rilis membawa branch fitur aktif:
   ```bash
   git checkout main
   git fetch origin && git log main..origin/main --oneline
   # Jalankan `git pull --ff-only origin main` jika ada commit upstream baru
   # Jalankan `git merge --no-ff <integration-branch>` jika ada branch fitur siap rilis
   ```

---

### Langkah 1: Resolusi Versi SemVer & Kurasi Issue Tertutup
1. Periksa versi saat ini di `package.json` dan daftar commit sejak tag terakhir:
   ```bash
   last_tag=$(git describe --tags --abbrev=0)
   git log "$last_tag"..HEAD --oneline
   ```
2. Ambil daftar GitHub Issues yang ditutup sejak tanggal tag terakhir (atau hari ini dalam zona waktu lokal `+07:00` sesuai arahan pengguna):
   ```bash
   gh issue list --state closed --limit 50 --json number,title,labels,closedAt,body,comments
   ```
3. **Aturan Kurasi Issue & Kredit Threads:**
   - **Saring status penutupan:** Periksa label dan komentar penutup; kecualikan issue berlabel `wontfix` dari daftar fitur baru, dan gabungkan duplikat/sub-tiket ke issue induknya (mis. `#240` → `#246`, `#258`–`#262` → `#235` / `#250`).
   - **Ekstrak kredit pengusul/pelapor:** Ambil nomor issue (`#NNN`) dan seluruh `@username` dari `Pengusul (Threads):`, `Pelapor (Threads):`, `Penanya (Threads):`, atau `Sumber Masukan:` pada body/komentar issue.
4. Tentukan nomor versi SemVer berikutnya (kecuali pengguna menetapkan versi eksplisit):
   - **Patch (`0.x.Y+1`)**: Perbaikan bug kecil, styling minor, atau dokumen internal.
   - **Minor (`0.X+1.0`)**: Fitur baru *backwards-compatible* (provider baru, modul UI/DB baru, pipeline distribusi).
   - **Major (`X+1.0.0`)**: Perubahan stabil mayor dengan breaking changes.

---

### Langkah 2: Sinkronisasi Manifes Versi
Perbarui nomor versi `X.Y.Z` secara serentak pada keempat berkas berikut:
1. `package.json` → `"version": "X.Y.Z"`
2. `src-tauri/tauri.conf.json` → `"version": "X.Y.Z"`
3. `src-tauri/Cargo.toml` → `version = "X.Y.Z"` di blok `[package]`
4. `tests/updateService.test.ts` → `assert.equal(APP_VERSION, 'X.Y.Z');`

---

### Langkah 3: Kompilasi Catatan Rilis pada `CHANGELOG.md`
1. Sisipkan seksi baru tepat di bawah garis `---` pada [CHANGELOG.md](file:///home/arthex1204/Koding/trawangan/CHANGELOG.md) dengan format standar:
   ```markdown
   ## [X.Y.Z] - YYYY-MM-DD

   ### 🚀 Ditambahkan (Added)
   - **Judul Fitur (#NNN — Usulan: `@user1`, `@user2`):**
     - Penjelasan singkat manfaat dan cara kerja fitur dari sudut pandang pengguna.

   ### 🔄 Diubah (Changed)
   - **Judul Peningkatan (#NNN — Masukan: `@user`):**
     - Penjelasan peningkatan kenyamanan atau alur penggunaan yang dirasakan trader.

   ### 🐛 Diperbaiki (Fixed)
   - **Judul Perbaikan (#NNN — Laporan: `@user`):**
     - Penjelasan masalah yang sebelumnya dialami pengguna dan bagaimana sekarang sudah beres.
   ```
2. **Aturan Bahasa Manusia (Wajib):**
   - Tulis seluruh catatan rilis dengan **bahasa Indonesia yang natural, singkat, dan langsung dipahami pengguna/trader sehari-hari** (bukan catatan internal developer).
   - **DILARANG** mencantumkan nama berkas kode (seperti `.svelte`, `.ts`, `.rs`, `.css`, `.test.ts`), nama fungsi/kelas/metode internal (seperti `formatCopyPriceValue`, `ChartSessionController`, `dedupeByKey`, `registerLegendAction`), nama hook/IPC, atau jargon implementasi yang tidak relevan bagi pengguna akhir.
   - Fokus pada **apa yang baru, apa yang lebih enak dipakai, tombol/shortcut apa yang bisa ditekan, dan masalah nyata apa yang hilang**.
   - Tetap cantumkan nomor issue (`#NNN`) dan kredit `@username` komunitas (Threads/DM/GitHub) untuk menghargai pengusul dan pelapor.
3. Validasi skrip ekstraksi agar tidak menghasilkan output kosong:
   ```bash
   node scripts/extract-changelog.cjs X.Y.Z
   ```

---

### Langkah 4: Quality Gate (Verifikasi Kualitas Wajib)
Jalankan seluruh pemeriksaan berikut dan pastikan **100% pass (0 error, 0 fail)**:
```bash
npm test && npm run check && npx tsc --noEmit && cargo check --manifest-path src-tauri/Cargo.toml && cargo test --manifest-path src-tauri/Cargo.toml
```
*(Menjalankan `cargo check` / `cargo test` juga menyinkronkan `src-tauri/Cargo.lock` dengan versi baru di `Cargo.toml`.)*

> [!CAUTION]
> **JANGAN PERNAH** melakukan commit/tag/push jika ada tes atau pengecekan yang gagal. Perbaiki akar masalahnya terlebih dahulu.

---

### Langkah 5: Git Commit & Tagging
```bash
git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock tests/updateService.test.ts CHANGELOG.md
git commit -m "feat(release): bump version to vX.Y.Z and update CHANGELOG"
git tag -a vX.Y.Z -m "Release vX.Y.Z: <Ringkasan Singkat Fitur>"
```
*(Gunakan tipe `chore(release):` bila rilis hanya berisi patch/perbaikan kecil.)*

---

### Langkah 6: Remote Push & Pemantauan CI/CD Release
1. Push branch `main` dan annotated tag ke `origin` (otomatis memicu `.github/workflows/release.yml` yang menjalankan `release`, `package-arch`, dan `publish`):
   ```bash
   git push origin main && git push origin vX.Y.Z
   ```
2. Ambil Run ID terbaru dan pantau hingga selesai:
   ```bash
   runId=$(gh run list --workflow="release.yml" --limit 1 --json databaseId -q ".[0].databaseId")
   gh run watch "$runId" --interval 15
   ```
3. **Penanganan Kegagalan Transient / Job Macet:**
   - Cek job gagal: `gh run view "$runId" --log-failed`
   - Cek step yang menggantung: `gh run view "$runId" --json jobs --jq '.jobs[] | {name, databaseId, status, activeStep: (.steps[] | select(.status == "in_progress"))}'`
   - Tarik log job macet setelah dibatalkan: `gh run cancel "$runId" && gh api --allow-escape-sequences repos/{owner}/{repo}/actions/jobs/<databaseId>/logs | tail -n 80`
   - Cek outage runner bila error jaringan eksternal: `gh issue list -R actions/runner-images --limit 5 --state open --json number,title,createdAt`
   - Rerun hanya job gagal setelah pulih: `gh run rerun "$runId" --job <databaseId> && gh run watch "$runId" --interval 15`
4. **Verifikasi Lampiran Aset Biner Resmi (`gh release view vX.Y.Z`):**
   ```bash
   gh release view vX.Y.Z --json tagName,name,url,assets --jq '{tagName, name, url, assets: [.assets[] | {name, size}]}'
   ```
   Pastikan seluruh aset rilis tersedia lengkap:
   - **Windows:** `*_x64-setup.exe` (+ `.sig`) & `*_x64_en-US.msi` (+ `.sig`)
   - **Linux:** `*_amd64.AppImage` (+ `.sig`), `*_amd64.deb` (+ `.sig`), `*.x86_64.rpm` (+ `.sig`), `trawangan-bin-<ver>-1-x86_64.pkg.tar.zst`, `PKGBUILD`, & `default.SRCINFO`
   - **macOS:** `*_aarch64.dmg` & `trawangan.app.tar.gz` (+ `.sig`)
   - **Manifes:** `latest.json` & `SHA256SUMS.txt`
5. *(Opsional)* Sinkronisasi ulang notes GitHub Release bila dibutuhkan:
   ```bash
   gh release edit vX.Y.Z --notes "$(node scripts/extract-changelog.cjs X.Y.Z)"
   ```

---

### Langkah 6B: Fallback Build Lokal (Saat GitHub Actions Error / Dinonaktifkan)
Jika tag sudah ter-push namun `release.yml` tidak terpicu, terus gagal, atau `gh workflow run` mengembalikan error level akun (mis. `HTTP 422: Actions has been disabled for this user.`):

1. **Langsung diagnosa singkat** (cek `gh api repos/{owner}/{repo}/actions/runs`, `gh auth status`, visibilitas repo `PUBLIC`/`PRIVATE`, dan `githubstatus.com`), sampaikan akar masalahnya ke pengguna, lalu **langsung arahkan/tawarkan eksekusi build lokal** — jangan hanya berhenti menunggu.
2. **Ekstrak source bersih dari tag** (`git archive vX.Y.Z`) ke folder sementara (di luar working tree agar `git status` tetap bersih) dan cek ketersediaan `podman` (atau `docker`).
3. **Bangun 3 paket Linux glibc 2.35 (`deb`, `rpm`, `AppImage`) di container `ubuntu:22.04`:**
   - Gunakan/simpan image builder reusable `localhost/trawangan-builder:ubuntu22` (WebKitGTK 4.1, Node.js 20, Rust stable, `rpm`, `patchelf`, `libfuse2`) dan named volume cache `trawangan-cargo-cache`.
   - Mount volume dengan flag `:Z` pada host Fedora/SELinux rootless.
   - Jalankan `npm ci`; jika `vite build` gagal karena missing `lightningcss.linux-x64-gnu.node`, jalankan:
     ```bash
     LIGHT_VER=$(node -p "require('./node_modules/lightningcss/package.json').version")
     npm install --no-save --ignore-scripts "lightningcss-linux-x64-gnu@${LIGHT_VER}"
     ```
   - Jalankan `APPIMAGE_EXTRACT_AND_RUN=1 npx tauri build --config '{"bundle":{"createUpdaterArtifacts":false}}'` bila password kunci signing belum tersedia di env.
4. **Bangun paket Arch Linux (`.pkg.tar.zst`, `PKGBUILD`, `.SRCINFO`):**
   - Jalankan `node scripts/build-arch-package.mjs --tag vX.Y.Z --deb <path-deb> --output <arch-dir>` lalu `makepkg -d --noconfirm && makepkg --printsrcinfo > /build/.SRCINFO` di container `docker.io/library/archlinux:base-devel` (mount `:Z`).
5. **Siapkan folder artefak & skrip signing/upload aman di `~/Downloads/trawangan-vX.Y.Z/`:**
   - Salin `.deb`, `.rpm`, `.AppImage`, `.pkg.tar.zst`, `PKGBUILD`, dan `.SRCINFO`.
   - Buat skrip `sign-and-upload-release.sh` yang:
     - Meminta password `~/.tauri/trawangan.key` via `read -r -s` (jangan pernah meminta password lewat chat).
     - Mengekspor `TAURI_SIGNING_PRIVATE_KEY_PATH` + `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` dan menjalankan `unset TAURI_SIGNING_PRIVATE_KEY` agar tidak konflik dengan flag `-f`/`-k`.
     - Menandatangani `.AppImage`, `.deb`, dan `.rpm` dengan `npx tauri signer sign --app-version X.Y.Z <file>`.
     - Menjalankan `scripts/extract-changelog.cjs` + `scripts/generate-release-manifests.mjs` untuk menghasilkan `latest.json` dan `SHA256SUMS.txt`.
     - Meng-upload ke GitHub Release `vX.Y.Z` setelah konfirmasi `[y/N]`.
   - Jika pengguna lupa password kunci updater, tawarkan opsi sementara meng-upload 6 paket Linux + `SHA256SUMS.txt` tanpa `.sig`/`latest.json` sambil menunggu Windows/macOS dan updater signature dari CI/CD.

---

### Langkah 7: Dokumentasi Otomatis Second Brain (Obsidian MCP)
Ekstrak catatan rilis dari `CHANGELOG.md` (`node scripts/extract-changelog.cjs X.Y.Z`) lalu langsung panggil tool `create_vault_file` pada MCP **`obsidian_dev_vault`** tanpa menunggu persetujuan pengguna *(jangan panggil `list_vault_files` dulu agar tidak timeout pada vault besar)*:
- **Lokasi Target:** `Project Logs/YYYY-MM-DD - Rilis vX.Y.Z <Ringkasan Singkat>.md`
- **Metadata Frontmatter:**
  ```yaml
  ---
  title: "Rilis vX.Y.Z - <Ringkasan Singkat>"
  date: "YYYY-MM-DD"
  tags:
    - "#dev-log"
    - "#trawangan"
    - "#release"
    - "#semver"
    - "#changelog"
  project: "[[Architecture/Trawangan - Crypto Charting Architecture]]"
  ---
  ```
- **Konten:** Sertakan teks changelog lengkap, daftar berkas manifes yang disentuh, status git commit & tag, `Run ID` CI/CD, daftar aset rilis terverifikasi, serta pranala Wikilinks ke catatan arsitektur relevan.
