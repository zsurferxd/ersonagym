# Costa Gym Design System - Harbor Athletic Pavilion

## Visual Direction
- **Mood:** Calm coastal architectural discipline optimized for high-contrast, glare-free front-desk reception screens and outdoor/gym-floor mobile use.
- **Primary Rail & Ink:** Abyssal Teal (`#0B2B33`) with Abyssal Soft (`#123D47`) subtle chrome divider.
- **Canvas & Surfaces:** Mineral Chalk (`#F3F6F6`) backdrop, pure white (`#FFFFFF`) elevated cards framed strictly by crisp `1px` Mist Border (`#D5E0DF`), subtle muted wash (`#E8EEEE`).
- **Action Accent:** Ocean Teal (`#0F766E`, hover `#115E59`, tint `#F0FDFA`, border `#99F6E4`) reserved exclusively for primary CTAs and active navigation states.
- **Operational Signals:**
  - Success / Active: `#15803D` on `#F0FDF4`
  - Alert / Expiring Soon (`<= 7` days) / Duplicate Check-In / Early Shift Close Warning: `#92400E` on `#FEF3C7` (Buoy Amber `#B45309` emphasis)
  - Expired / Destructive: `#B91C1C` on `#FEF2F2`
- **Typography:**
  - Language: Indonesian-only operational UI (`id`).
  - UI Display & Body: `Manrope` (weights 400-800 via `@fontsource/manrope`)
  - Tabular Metrics, Currency (Rp), Member Codes (`CST-XXX`), Dates/Times: `IBM Plex Mono` (`font-mono tabular-nums` via `@fontsource/ibm-plex-mono`)
- **Logo Treatment:** Typographic wordmark placeholder `COSTA GYM` with wide tracking (`tracking-[0.16em] uppercase`), paired with minimal geometric `CG` tab favicon (`public/favicon.svg`).

## Accessibility & Ergonomics
- All body text, placeholders (`#5B7277`), and semantic status badges meet or exceed WCAG AA (`>= 4.5:1`).
- Native `<button>`, `<a href>`, `<input>`, and `<select>` controls throughout (zero clickable `<div>`/`<tr>`/`<li>`), minimum 36-44px hit targets, `Escape` dismissal for all modal dialogs, explicit width/height sizing on all images, and `text-wrap: pretty` on paragraphs.

## Architecture & Security Surface Boundaries
- **Public Pass Host (`costagym.ersona.site`):**
  - `/` renders minimal `COSTA GYM` screen (`PublicMinimalPage.jsx`).
  - `/member/<card_token>` renders the public digital card (`PublicMemberCardPage.jsx` + `MemberCard.jsx`) backed by `get_public_member_card(p_card_token)` Postgres RPC, which excludes member phone numbers and internal staff notes at the SQL level.
- **Staff Operations Host (`admincosta.ersona.site`):**
  - Authenticated employee session (`username@costagym.local` backed by Supabase Auth & `profiles`, roles `Owner` & `Staff`).
  - Owner Dashboard organizes top categories into **Lihat Keuangan**, **Pengaturan Tarif**, and **Pengaturan Akun Karyawan** (managing username, password, `Owner`/`Staff` role, and 5 granular privileges via `manage-staff` Edge Function + `owner_update_staff_username` RPC).
  - Continuous Auto-Shift (`07:00 - 18:00`) runs automatically via `ensure_active_shift` and `close_active_shift` counted from the previous closure timestamp without manual shift-open forms, showing a non-blocking warning when closing prior to `17:30`.
  - Desk QR check-in supports Web Serial API (`navigator.serial` USB-COM) and global USB-HID keyboard bursts for instant zero-modal recording into `member_visits`, Web Audio beep feedback, in-app live toast banner, and Windows `Notification API` alerts.
  - Member avatars and QRIS payment proof images compress client-side to WebP and upload via JWT-authenticated Cloudflare Worker (`media-costa.ersona.site`) to Cloudflare R2 (`costagym-media`). QRIS proof reads require valid Bearer JWT.
