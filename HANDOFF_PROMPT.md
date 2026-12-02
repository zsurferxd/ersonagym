# Handoff Prompt — Costa Gym (Branch `production`)

Salin seluruh teks di dalam blok kode berikut ke AI Agent di PC lain:

```text
Kita melanjutkan pengembangan aplikasi produksi **Costa Gym** pada repository `https://github.com/zsurferxd/ersonagym.git` branch **`production`**.

### 1. Setup Awal & Aturan Kerja
- Clone/pull branch **`production`** (`git clone -b production https://github.com/zsurferxd/ersonagym.git .` atau `git pull origin production`). **Jangan ubah branch `main`** (tetap dipakai untuk `gym-demo.ersona.site`).
- Jalankan `npm install` jika `node_modules` belum ada.
- **Wajib gunakan skills** yang relevan di workspace/global setiap kali bekerja (`impeccable`, `antislop`, `supabase`, `supabase-postgres-best-practices`, `cloudflare`, `wrangler`).
- Setiap selesai perubahan kode: jalankan `npx oxlint src` & `npm run build` untuk verifikasi, lalu **selalu commit & push otomatis** ke branch `production`.
- Baca `PRODUCT.md`, `DESIGN.md`, `DATABASE_MIGRATION.md`, `src/OperationalApp.jsx`, dan folder `supabase/migrations/` sebelum mengubah kode.

### 2. Status Infrastruktur Live (Sudah Terpasang & Aktif)
- **Supabase Project:** `Costa Gym` (`ref: qpvfgseqxhvkeqkdtmxv`, region `ap-southeast-1`, URL `https://qpvfgseqxhvkeqkdtmxv.supabase.co`).
  - Seluruh migrasi `20261202000001` s.d. `20261203000001` sudah diterapkan ke database live.
  - Edge Function `manage-staff` (v4, `verify_jwt: true`) sudah aktif dengan CORS allowlist (`https://admincosta.ersona.site`, `https://costagym.pages.dev`, preview `*.costagym.pages.dev`, `localhost`).
- **Cloudflare (`ersona.site` — Zone ID `3c77a2619ae2db07938f652369c04960`):**
  - R2 Bucket & Media Worker: `costagym-media` (`workers/media-worker/`).
  - Arsitektur 2 domain: `costagym.ersona.site` (`/` tampilan minimal Costa Gym, `/member/<card_token>` kartu publik) & `admincosta.ersona.site` (aplikasi operasional staf).
  - **Bot Fight Mode** (`enable_js: true`, `fight_mode: true`) dan **Rate Limiting** (`20 request / 10 detik` per IP, block `10s`) sudah aktif untuk `admincosta.ersona.site`, `costagym.ersona.site`, dan `media-costa.ersona.site`.

### 3. Ringkasan Perubahan 10 Commit Terakhir (`54da6ba` → `27dc456`)
1. `54da6ba` — Tambah upload foto via kamera, QR kartu member privat (`card_token`), template WA, lock koreksi member 24 jam, Tong Sampah (retensi 3 bulan), & tab **Data** (`DataPage.jsx`).
2. `3d84599` — Placeholder commit.
3. `4fce8a9` — Grant privilege `authenticated` pada tabel `membership_periods` & `deletion_requests` (`20261202000007`).
4. `96e933e` — Pisahkan pengaturan tarif dan editor template WA beserta live preview di Pengaturan.
5. `caff098` — Collapse bagian permissions saat buat staf baru, reset permissions saat ganti role, & rapikan spasi dash pada struk.
6. `387c5d4` — Terapkan **rule hapus langsung < 1 jam untuk staff** (`staff_soft_delete_recent_item`, > 1 jam wajib ajukan hapus ke Owner), tambah tombol hapus pada tab **Aktivitas Kunjungan Gym** (mendukung `member_visit` & Tong Sampah), dan hapus akhiran `(@username)` sehingga hanya tampil **display name** (`20261202000008` + `formatStaffName`).
7. `d66fb7c` — Sinkronisasi tombol **Back** browser antar tab (`?tab=...`) serta untuk form/modal/sub-tab di dalam halaman (`src/utils/useHistoryBack.js`).
8. `9999f60` — Tab **Aktivitas Kunjungan Gym** di halaman Member dibuat khusus untuk kunjungan **Member** saja (tanpa walk-in), plus tambah fitur pencarian nama/kode/struk & filter tanggal di riwayat tab Member, Pengunjung, dan Kasir.
9. `e240924` — Perketat CORS Edge Function `manage-staff` (hapus `*`, pakai allowlist origin) & deploy v4 ke Supabase.
10. `27dc456` — Aktifkan **Supabase Realtime** (`20261203000001_enable_realtime_publication.sql`) pada 10 tabel operasional + silent auto-sync (debounce 500ms) & focus/visibility catch-up di `src/OperationalApp.jsx` agar transaksi/kunjungan dari PC lain otomatis muncul tanpa refresh browser.

### 4. Catatan Tambahan Security & Operasional
- Ganti password akun default (`owner`/`kasir`) oleh user sendiri di fase akhir/operasional.
- Celah keamanan lanjutan (Solusi #2: kunci `UPDATE pos_items`, kunci `opening_cash` di `shifts`, validasi harga server-side) dan fitur hapus member (Owner tidak boleh hapus member; hanya developer via Supabase) belum diaktifkan dan menunggu instruksi berikutnya.

Silakan cek `git status` dan lanjutkan instruksi saya berikutnya!
```
