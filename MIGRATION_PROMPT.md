# Prompt Migrasi & Redesign Produksi — Costa Gym

Salin prompt di bawah ini untuk memulai sesi di workspace/folder baru:

---

```text
Kita akan memigrasi dan me-redesign aplikasi demo gym menjadi aplikasi produksi untuk klien **Costa Gym**.

### 1. Setup Workspace & Referensi Kode
- Clone repository `https://github.com/zsurferxd/ersonagym.git` pada branch **`production`** (JANGAN ubah branch `main` karena `main` tetap dipakai untuk `gym-demo.ersona.site`).
- Baca `DATABASE_MIGRATION.md` dan seluruh file di `src/` untuk memahami struktur dan fitur yang sudah ada.
- **Wajib gunakan skills** yang relevan di workspace/global setiap kali bekerja (`impeccable`, `antislop` + `antislop-ui`/`antislop-human`, `supabase`, `supabase-postgres-best-practices`, `cloudflare`, `wrangler`).
- Cek akun MCP Supabase & MCP Cloudflare yang sudah tersambung terlebih dahulu.

---

### 2. Redesign Visual Baru (Jangan Sama Persis dengan Demo)
Secara garis besar alur, fitur, dan struktur halaman tetap mengikuti demo (full-width responsif di PC, aman di mobile), **namun ubah tampilan visualnya agar punya identitas sendiri untuk Costa Gym**:
- **Branding:** Ubah semua tulisan & aset `Ersona Gym` menjadi **Costa Gym** (termasuk `index.html`, logo, struk digital, kartu member).
- **Color Palette Baru:** Ganti palet demo saat ini (`#121512` obsidian + `#A84805` copper + `#FBFBFA` canvas) ke palet baru yang berkarakter kuat, kontras tinggi (WCAG AA+), dan cocok untuk brand **Costa Gym** (misalnya nuansa *coastal athletic* / deep navy-slate atau emerald-forest dengan aksen baru yang tegas — tentukan 1 sistem token warna di `src/index.css`).
- **Font Baru:** Ganti `@fontsource/plus-jakarta-sans` dengan kombinasi font lain yang modern dan berkarakter (misal `Outfit` / `Manrope` / `DM Sans` untuk display/body, dipadukan dengan font tabular/mono yang rapi).
- **Style Refinement:** Segarkan gaya sidebar/header, card border/shadow, tombol, dan badge agar terasa seperti aplikasi baru yang dibuat khusus untuk Costa Gym, namun tetap bersih, cepat dioperasikan kasir, dan lolos `impeccable detect`.

---

### 3. Migrasi Database & Auth (Supabase via MCP)
Gunakan organisasi Supabase `costagym` (buat project baru jika belum ada, region Singapore) dan terapkan:
- **Skema Tabel PostgreSQL + RLS (`supabase-postgres-best-practices`):**
  - `profiles` (`id uuid PK ref auth.users`, `username text UNIQUE`, `full_name text`, `role text ('owner'|'kasir')`, `permissions jsonb`, `is_active boolean`, `created_at`)
  - `members` (tambahkan `card_token text UNIQUE NOT NULL` acak 22–24 karakter, `photo_url text`, `membership_history jsonb`, dll.)
  - `member_visits` (`id`, `member_id ref members`, `visited_at`, `method ('qr'|'manual')`)
  - `shifts` (shift manual: nama karyawan, jam shift, cash awal, cash aktual, variance, notes, status)
  - `visits` (pengunjung harian walk-in + `qris_proof_url`)
  - `pos_items`, `transactions`, `ledger_entries`, `settings` (tarif walk-in & member bulanan)
- **Auth Login via Username:**
  - Matikan *Email Confirmation* di Supabase Auth.
  - Form login staf hanya meminta **Username** + **Password** (frontend otomatis mengubah `username` menjadi `<username>@costagym.local` saat memanggil `supabase.auth.signInWithPassword()`).
  - Buat **2 akun awal default**:
    1. `owner` (role: `owner`, password: `owner123`)
    2. `kasir` (role: `kasir`, password: `kasir123`)
- **Manajemen Akun & Privilege di Dashboard Owner:**
  - Buat fitur di Dashboard Owner agar Owner bisa **membuat akun staf baru**, mengubah role (`owner` / `kasir`), dan mengatur **izin/privilege spesifik** (misal: akses dashboard keuangan, edit/hapus transaksi, edit member, atur tarif) melalui **Supabase Edge Function** (memakai `service_role`, tervalidasi hanya boleh diakses user `owner`).
- **Refactor `src/repositories/`:**
  - Ubah semua repo (`memberRepo`, `visitRepo`, `posRepo`, `ledgerRepo`, `shiftRepo`, `settingsRepo`) menjadi `async` ke `@supabase/supabase-js`.
  - Hapus `seedData.js`, `storageClient.js`, dan panel switcher *Live Demo*.

---

### 4. Storage Media via Cloudflare R2 Bucket (MCP Cloudflare)
- Buat **Cloudflare R2 Bucket** (mis. `costagym-media`) dan **Cloudflare Worker** ringan untuk upload & akses gambar WebP (foto member & bukti QRIS) dengan verifikasi JWT dari Supabase Auth agar aman.
- `convertImageToWebP()` di client tetap mengompres gambar ke WebP sebelum di-upload ke R2 Worker, lalu URL/key-nya disimpan di database Supabase.

---

### 5. Arsitektur 2 Domain & Privasi Kartu Member (Cloudflare Pages)
- Host pada **1 project Cloudflare Pages** dari branch **`production`** dengan **2 Custom Domain**:
  1. **`costagym.ersona.site`**:
     - `/` (root): tampilkan halaman minimal bertuliskan **Costa Gym** saja (bukan web profile).
     - `/member/<card_token>`: tampilkan kartu member digital publik (hanya **Nama, Foto, Kode Member, Status, Masa Berlaku, dan QR Code** — **sembunyikan Nomor HP & Catatan**).
  2. **`admincosta.ersona.site`**:
     - Sistem operasional staf (halaman login, dashboard owner, pengunjung, member, kasir, shift).
- Pastikan SPA fallback routing (`/member/*` -> `index.html`) aktif di Cloudflare Pages.

---

### 6. QR Scanner Meja Kasir (Web Serial API + Fallback Keyboard HID)
- QR pada kartu member memuat `card_token` (atau URL check-in dengan `card_token`).
- Di sistem admin (`admincosta.ersona.site`), sediakan tombol **"Hubungkan Scanner (COM)"** memakai **Web Serial API** (`navigator.serial.requestPort()`) untuk 2D QR Scanner mode USB-COM, plus fallback mode keyboard USB-HID.
- Saat QR di-scan lewat scanner meja kasir:
  - Sistem langsung otomatis mencatat kunjungan ke `member_visits` di Supabase (tanpa pop-up konfirmasi admin).
  - Bunyikan *beep* (Web Audio API) dan tampilkan **Windows Notification (`Notification API`)** / banner toast berisi **foto member, nama, kode member, status aktif/expired, dan total kunjungan** meskipun tab browser diminimize.
```
