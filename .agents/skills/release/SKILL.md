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
7. Workflow `release.yml` berstatus `success` dan seluruh aset resmi terkonfirmasi lengkap pada GitHub Release (Windows `.exe`/`.msi`, macOS `.dmg`/`.app.tar.gz`, Linux `.AppImage`/`.deb`/`.rpm`/`.pkg.tar.zst`, `PKGBUILD`, `default.SRCINFO`, `latest.json`, `SHA256SUMS.txt`).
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
