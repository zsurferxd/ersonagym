# Handoff Prompt — Costa Gym (Branch `production`)

Salin seluruh teks di dalam blok kode berikut ke AI Agent di PC lain agar langsung memahami arsitektur, aturan database, dan status project terbaru:

```text
Kita melanjutkan pengembangan aplikasi produksi **Costa Gym** pada repository `https://github.com/zsurferxd/ersonagym.git` branch **`production`**.

### 1. Setup Awal & Aturan Kerja
- Clone atau pull branch **`production`** (`git clone -b production https://github.com/zsurferxd/ersonagym.git .` atau `git pull origin production`). **Jangan ubah branch `main`** (dipakai terpisah untuk demo `gym-demo.ersona.site`).
- Jalankan `npm install` jika `node_modules` belum tersedia.
- Gunakan skills yang relevan di workspace/global setiap kali bekerja (`impeccable`, `antislop`, `supabase`, `supabase-postgres-best-practices`, `cloudflare`, `wrangler`).
- Setiap selesai perubahan kode: jalankan `npm run lint` (`oxlint`) & `npm run build` (`vite build`) untuk verifikasi, lalu **commit & push ke branch `production`**.
- Baca `PRODUCT.md`, `DESIGN.md`, `DATABASE_MIGRATION.md`, `src/OperationalApp.jsx`, `src/repositories/`, dan `supabase/migrations/` sebelum mengubah alur bisnis atau skema database.

### 2. Status Infrastruktur Live
- **Supabase Project:** `Costa Gym` (`ref: qpvfgseqxhvkeqkdtmxv`, region `ap-southeast-1`, URL `https://qpvfgseqxhvkeqkdtmxv.supabase.co`).
  - Seluruh **13 migrasi** (`20261202000001` s.d. `20261203000005_add_discount_support.sql`) sudah diterapkan ke database live.
  - Edge Function `manage-staff` (`supabase/functions/manage-staff/index.ts`, `verify_jwt: true`) aktif dengan CORS allowlist (`https://admincosta.ersona.site`, `https://costagym.pages.dev`, preview `*.costagym.pages.dev`, `localhost`).
- **Cloudflare (`ersona.site` — Zone ID `3c77a2619ae2db07938f652369c04960`):**
  - R2 Bucket & Media Worker: `costagym-media` (`workers/media-worker/src/index.js`, `workers/media-worker/wrangler.jsonc`).
  - Security Headers & CSP untuk Cloudflare Pages ada di `public/_headers`.
  - Arsitektur 2 domain: `costagym.ersona.site` (`/` tampilan minimal Costa Gym, `/member/<card_token>` kartu publik) & `admincosta.ersona.site` (aplikasi operasional staf).
  - **Bot Fight Mode** & **Rate Limiting** (`20 request / 10 detik` per IP, block `10s`) aktif untuk `admincosta.ersona.site`, `costagym.ersona.site`, dan `media-costa.ersona.site`.

### 3. Peta Struktur Kode (`src/` & `workers/`)
- **Entry & Router:** `src/App.jsx`, `src/utils/domainRouter.js`, `src/OperationalApp.jsx` (state pusat, auto-sync Realtime + focus/visibility catch-up, scan QR desktop).
- **Halaman (`src/pages/`):**
  - `OwnerDashboard.jsx` — ringkasan omzet, saldo bersih, grafik pendapatan, ledger kas manual, pengaturan tarif/template WA, & `StaffManagementSection`.
  - `VisitorsPage.jsx` — pencatatan pengunjung harian (walk-in), dukungan diskon nominal bebas, upload bukti QRIS, & riwayat.
  - `MembersPage.jsx` — pendaftaran member baru, perpanjangan, diskon, kartu QR, aktivitas check-in, & sub-tab riwayat transaksi member.
  - `PosPage.jsx` — kasir/POS, kelola menu (`Tambah`, `Edit`, `Nonaktifkan`), keranjang tersinkron, diskon, checkout atomik (`create_pos_sale_atomic`), & riwayat transaksi.
  - `ShiftPage.jsx` — rekap kas shift berjalan, tutup shift, & riwayat shift.
  - `DataPage.jsx` — laporan gabungan, export, log check-in member, serta Tong Sampah & permintaan hapus.
  - `LoginPage.jsx`, `PublicMinimalPage.jsx`, `PublicMemberCardPage.jsx`.
- **Repositories (`src/repositories/`):** `authRepo.js`, `visitRepo.js`, `memberRepo.js`, `posRepo.js`, `shiftRepo.js`, `ledgerRepo.js`, `trashRepo.js`, `settingsRepo.js`.
- **Komponen & Utilitas Kunci:** `AppShell.jsx`, `MemberDetailModal.jsx`, `QrCheckInModal.jsx`, `MemberCheckInPage.jsx`, `ReceiptModal.jsx`, `DeleteOrRequestModal.jsx`, `StaffManagementSection.jsx`, `QrisProofUpload.jsx`, `MediaImage.jsx`, `formatters.js` (perhitungan kalender WIB via `addCalendarMonths`), `scannerService.js`, `useHistoryBack.js`, `useTodayKey.js`.

### 4. Perubahan Terbaru (`d05846d` → `dc71fbc`)
1. `d05846d` — Tambah `public/_headers` (HTTP Security Headers & CSP untuk Cloudflare Pages).
2. `ad1e365` — Audit keamanan, bugfix, & pembersihan dead code (`20261203000002`–`20261203000004`):
   - RPC atomik server-side (`create_walkin_atomic`, `create_member_atomic`, `renew_member_atomic`, `create_pos_sale_atomic`) & blokir direct REST `INSERT` (`WITH CHECK (false)`).
   - Validasi skema `https://` pada URL media/QRIS di RPC atomik & `buildWhatsAppUrl`.
   - `public.profiles` masuk publikasi `supabase_realtime` + `refreshCurrentProfile` agar akun staf nonaktif/diubah izinnya langsung sinkron.
   - Endpoint `DELETE /media/<key>` di `workers/media-worker/src/index.js` dibatasi khusus `owner`.
   - Perbaikan alur: scan QR member expired menampilkan konfirmasi `"Tetap Catat Kunjungan"`, menu kasir bisa `Edit` & `Nonaktifkan`, Tong Sampah menyatukan walk-in + transaksi ikutannya menjadi 1 baris, hapus dependensi tak terpakai `lucide-react` & dead exports.
3. `b8ed655`, `7f194ba`, `dc71fbc` — Tambah fitur **diskon nominal bebas (integer)** di Pengunjung, Member, & Kasir (`20261203000005_add_discount_support.sql` + badge diskon di riwayat/struk) serta sub-tab riwayat transaksi member di `MembersPage.jsx`.

### 5. Aturan Bisnis & Guard Database (Jangan Dilanggar)
- **Semua write transaksi/member/visit/POS lewat RPC atomik:** `create_walkin_atomic`, `create_member_atomic`, `renew_member_atomic`, `create_pos_sale_atomic`, `record_member_visit_by_token`. Direct `INSERT` ke tabel terkait ditolak RLS.
- **Guard Member 24 Jam (`trg_members_guard_update` & `trg_members_guard_delete`):** Dari aplikasi, koreksi/pengurangan `end_date` atau hapus member hanya diizinkan dalam 24 jam pertama (`correct_new_member_period`). Perubahan manual oleh developer dilakukan langsung lewat Supabase SQL Editor (`set_config('app.bypass_member_guard', 'on', true)`).
- **Guard Hapus 1 Jam untuk Staf:** Staf hanya bisa soft-delete langsung item < 1 jam (`staff_soft_delete_recent_item`); lewat 1 jam wajib kirim ke `deletion_requests` untuk persetujuan Owner. Tong Sampah menyimpan retensi 3 bulan.

### 6. Catatan Deploy & Operasional
- Jika mengubah `workers/media-worker/src/index.js`, deploy ulang Cloudflare Worker (`npx wrangler deploy` di folder `workers/media-worker`).
- Ganti password akun default (`owner`/`kasir`) oleh user sendiri sebelum serah terima operasional penuh, dan pertimbangkan mengaktifkan Leaked Password Protection di Supabase Auth Dashboard.

Silakan cek `git status` dan lanjutkan instruksi saya berikutnya!
```
