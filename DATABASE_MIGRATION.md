# Panduan Migrasi Database: Ersona Gym (Local Session ke PostgreSQL / Supabase)

Dokumen ini mencatat arsitektur penyimpanan data demo pada tahap *local session* (`localStorage`) dan pemetaan 1:1 ke skema PostgreSQL / Supabase saat klien siap masuk ke tahap produksi.

Seluruh akses data pada aplikasi sudah diisolasi di dalam folder `src/repositories/`. Komponen React tidak pernah memanggil `localStorage` secara langsung.

---

## 1. Daftar Key `localStorage` dan Struktur JSON

| Key `localStorage` | Deskripsi | Struktur JSON (per item / objek) |
|---|---|---|
| `ersona_demo_v2_members` | Data member gym | `[{ "id": "uuid", "memberCode": "ERS-001", "name": "string", "phone": "string", "notes": "string", "photoWebp": "data:image/webp \| null", "startDate": "ISO8601", "endDate": "ISO8601", "membershipHistory": "[...]", "createdAt": "ISO8601" }]` |
| `ersona_demo_v2_ledger` | Catatan pemasukan manual & pengeluaran | `[{ "id": "uuid", "type": "income \| expense", "title": "string", "category": "string", "amount": 50000, "paymentMethod": "Tunai \| QRIS \| Transfer", "notes": "string", "createdAt": "ISO8601" }]` |
| `ersona_demo_v2_visits` | Riwayat kunjungan walk-in | `[{ "id": "uuid", "visitorName": "string", "qty": 1, "unitPrice": 30000, "totalAmount": 30000, "paymentMethod": "Tunai \| QRIS \| Transfer", "qrisProofWebp": "data:image/webp \| null", "visitedAt": "ISO8601", "shiftId": "uuid \| null" }]` |
| `ersona_demo_v2_pos_items` | Katalog menu kasir | `[{ "id": "uuid", "name": "string", "category": "string", "price": 15000 }]` |
| `ersona_demo_v2_transactions` | Semua transaksi (Tiket Harian, Membership, Belanja) | `[{ "id": "uuid", "receiptNo": "INV-...", "category": "Tiket Harian \| Membership \| Belanja", "customerName": "string", "memberId": "uuid \| null", "shiftId": "uuid \| null", "paymentMethod": "Tunai \| QRIS \| Transfer", "qrisProofWebp": "data:image/webp \| null", "items": [{ "name": "string", "qty": 1, "price": 30000 }], "totalAmount": 30000, "createdAt": "ISO8601" }]` |
| `ersona_demo_v2_shifts` | Riwayat buka & tutup shift kasir | `[{ "id": "uuid", "cashierName": "string", "shiftLabel": "Shift Pagi \| Shift Sore", "timeRange": "08:00 - 17:00", "openedAt": "ISO8601", "closedAt": "ISO8601 \| null", "openingCash": 500000, "cashTotal": 0, "qrisTotal": 0, "transferTotal": 0, "expectedCash": 500000, "actualCash": "number \| null", "variance": "number \| null", "notes": "string", "status": "open \| closed" }]` |
| `ersona_demo_v2_settings` | Pengaturan sesi demo | `{ "demoRole": "owner \| kasir", "businessName": "Ersona Gym" }` |
| `ersona_demo_v2_initialized` | Penanda seed awal sudah berjalan | `true \| false` |

---

## 2. Pemetaan 1:1 ke Tabel PostgreSQL / Supabase

### `members` (dari `ersona_demo_v2_members`)
```sql
CREATE TABLE public.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_code text UNIQUE NOT NULL,
  name text NOT NULL,
  phone text NOT NULL,
  notes text DEFAULT '',
  start_date timestamptz NOT NULL,
  end_date timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_members_end_date ON public.members(end_date);
```

### `shifts` (dari `ersona_demo_v2_shifts`)
```sql
CREATE TABLE public.shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cashier_user_id uuid REFERENCES auth.users(id),
  cashier_name text NOT NULL,
  shift_label text NOT NULL DEFAULT 'Shift Pagi',
  time_range text NOT NULL DEFAULT '08:00 - 17:00',
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  opening_cash integer NOT NULL CHECK (opening_cash >= 0),
  cash_total integer NOT NULL DEFAULT 0,
  qris_total integer NOT NULL DEFAULT 0,
  transfer_total integer NOT NULL DEFAULT 0,
  expected_cash integer NOT NULL DEFAULT 0,
  actual_cash integer,
  variance integer,
  notes text DEFAULT '',
  status text NOT NULL CHECK (status IN ('open', 'closed')) DEFAULT 'open'
);
```

### `visits` (dari `ersona_demo_v2_visits`)
```sql
CREATE TABLE public.visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_name text NOT NULL DEFAULT 'Pengunjung Harian',
  qty integer NOT NULL CHECK (qty > 0) DEFAULT 1,
  unit_price integer NOT NULL DEFAULT 30000,
  total_amount integer NOT NULL CHECK (total_amount >= 0),
  payment_method text NOT NULL CHECK (payment_method IN ('Tunai', 'QRIS', 'Transfer')),
  qris_proof_url text,
  visited_at timestamptz NOT NULL DEFAULT now(),
  shift_id uuid REFERENCES public.shifts(id) ON DELETE SET NULL
);
CREATE INDEX idx_visits_visited_at ON public.visits(visited_at DESC);
```

### `pos_items` (dari `ersona_demo_v2_pos_items`)
```sql
CREATE TABLE public.pos_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL,
  price integer NOT NULL CHECK (price >= 0),
  is_active boolean NOT NULL DEFAULT true
);
```

### `transactions` (dari `ersona_demo_v2_transactions`)
```sql
CREATE TABLE public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_no text UNIQUE NOT NULL,
  category text NOT NULL CHECK (category IN ('Tiket Harian', 'Membership', 'Belanja')),
  customer_name text NOT NULL,
  member_id uuid REFERENCES public.members(id) ON DELETE SET NULL,
  shift_id uuid REFERENCES public.shifts(id) ON DELETE SET NULL,
  payment_method text NOT NULL CHECK (payment_method IN ('Tunai', 'QRIS', 'Transfer')),
  qris_proof_url text,
  items jsonb NOT NULL,
  total_amount integer NOT NULL CHECK (total_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_transactions_created_at ON public.transactions(created_at DESC);
CREATE INDEX idx_transactions_shift_id ON public.transactions(shift_id);
```

### Catatan Auth, Storage & Row Level Security (RLS)
- **Bukti QRIS WebP (`qrisProofWebp`):** Pada versi demo, `convertImageToWebP()` di `src/utils/imageConverter.js` menghasilkan Data URL WebP. Saat migrasi ke Supabase, unggah blob WebP hasil konversi ke **Supabase Storage** bucket `qris-proofs`, lalu simpan path/URL publiknya di kolom `qris_proof_url`.
- **RLS:** Aktifkan RLS pada seluruh tabel (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`). Gunakan tabel `profiles` (`id uuid REFERENCES auth.users`, `role text CHECK (role IN ('owner', 'kasir'))`) untuk menggantikan `demoRole`.
  - **Owner:** Akses penuh `SELECT`, `INSERT`, `UPDATE`, termasuk audit riwayat `shifts` dan `transactions`.
  - **Kasir:** Akses `SELECT` & `INSERT` pada `members`, `visits`, `transactions`, `pos_items`, serta `INSERT`/`UPDATE` pada `shifts` yang masih `open`.

---

## 3. Checklist Migrasi di `src/repositories/`

Saat klien setuju melanjutkan ke produksi, ubah fungsi berikut menjadi `async` ke `supabaseClient` (dan hapus `seedData.js` serta `storageClient.js`):

- [ ] `src/repositories/memberRepo.js`: `getAll()`, `getById()`, `getExpiringSoon()`, `create()`, `renew()`
- [ ] `src/repositories/visitRepo.js`: `getAll()`, `getTodayVisits()`, `getTodayVisitorCount()`, `createWalkIn()` (+ upload WebP ke Supabase Storage)
- [ ] `src/repositories/posRepo.js`: `getCatalog()`, `addCatalogItem()`, `getTransactions()`, `recordTransaction()`, `getTodayRevenueBreakdown()`, `getLast7DaysRevenue()`
- [ ] `src/repositories/shiftRepo.js`: `getAll()`, `getActiveShift()`, `getClosedShifts()`, `getShiftSummary()`, `openShift()`, `closeActiveShift()`
- [ ] `src/repositories/settingsRepo.js`: ganti `demoRole` dengan `supabase.auth.getUser()` + `profiles.role`; hapus `resetDemoData()` pada build produksi.
- [ ] `src/App.jsx`: ubah `loadSnapshot()` menjadi `async` di dalam `useEffect` dengan state loading.

---

## 4. Rencana Fitur Produksi (Saat Migrasi ke Supabase)

### A. Link Kartu Member Acak (`card_token`)
- Tambahkan kolom `card_token text UNIQUE NOT NULL` pada tabel `public.members` (diisi token acak 22–24 karakter saat member dibuat).
- **Arsitektur 2 Domain:**
  - `costagym.ersona.site`:
    - `/` (halaman utama): tampilan minimal hanya tulisan **Costa Gym** (bukan web profile).
    - `/member/<card_token>`: rute publik kartu member (mis. `costagym.ersona.site/member/unsAh754s2ghsc7823bHIK`) dengan SPA fallback ke `index.html`.
  - `admincosta.ersona.site`: sistem operasional kasir & owner (login, dashboard, pengunjung, member, kasir, shift).
- QR Code pada kartu member berisi `card_token` (atau URL check-in yang memuat `card_token`).

### B. QR Scanner Meja Kasir (Opsi A: Web Serial API + Fallback Keyboard HID)
- **Hardware:** 2D QR Scanner disetel ke mode **USB-COM (Virtual Serial)** agar hasil scan masuk ke port `COMx` dan tidak mengetik ke aplikasi lain saat kasir bekerja.
- **Browser Integration (Chrome/Edge):**
  - Tambahkan tombol **"Hubungkan Scanner (COM)"** di header/tab Member menggunakan `navigator.serial.requestPort()`.
  - Saat ada data masuk dari port serial, sistem langsung memanggil Supabase (`record_member_visit_by_token`) untuk mencatat kunjungan ke tabel `member_visits` secara otomatis tanpa klik konfirmasi admin.
  - Tetap sediakan fallback mode **USB-HID (Keyboard)** pada halaman Kiosk Check-in.
- **Notifikasi Background & Feedback:**
  - Bunyi *beep* via Web Audio API + **Windows Notification (`Notification API`)** di pojok layar berisi **foto member, nama, kode, status aktif/expired, dan total kunjungan** meskipun tab browser diminimize.
  - Setup PC kasir: masukkan domain aplikasi ke daftar **Always keep these sites active** di Settings → Performance Chrome/Edge agar koneksi serial tidak terputus saat tab inactive.

### C. Auth Username, Manajemen Akun & Hak Akses (Owner Dashboard)
- **Login pakai Username:** Form login menerima `username` (mis. `owner`, `kasir`), lalu dikonversi otomatis ke email internal (`<username>@costagym.local`) untuk `supabase.auth.signInWithPassword()`. Email confirmation dimatikan di Supabase Auth.
- **2 Akun Awal Default:**
  - `owner` (role: `owner`, password default: `owner123`)
  - `kasir` (role: `kasir`, password default: `kasir123`)
- **Manajemen Akun & Privilege di Dashboard Owner:**
  - Owner dapat membuat akun staf baru, mengubah role (`owner` / `kasir`), dan mengatur izin/privilege spesifik (via Supabase Edge Function dengan `service_role` yang terproteksi hanya untuk `owner` + kolom `permissions jsonb` di `public.profiles`).

### D. Privasi Kartu Publik, Hosting 2 Domain & Storage Bucket
- Halaman publik `costagym.ersona.site/member/<card_token>` hanya menampilkan Nama, Foto, Kode Member, Status, Masa Berlaku, dan QR Code (Nomor HP & Catatan disembunyikan).
- `costagym.ersona.site` & `admincosta.ersona.site` di-host pada 1 project Cloudflare Pages (branch `production`) dengan deteksi `window.location.hostname`.
- Foto member & bukti QRIS disimpan di **Cloudflare R2 Bucket** (10 GB gratis, egress \$0) melalui endpoint Cloudflare Worker yang memverifikasi token Supabase Auth.
