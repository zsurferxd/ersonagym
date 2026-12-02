# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Kasir / Frontdesk Costa Gym**: Operates from the reception desktop PC (Chrome/Edge on Windows with a 2D QR scanner on USB-COM or USB-HID fallback) and mobile/tablet to record daily walk-in visitors, register and renew members, check in members via QR or manual lookup, process mini POS sales, print or send WhatsApp digital receipts, and open/close manual cashier shifts.
- **Owner Costa Gym**: Reviews revenue, expenses, net balance, revenue trends, manual ledger entries, gym visit activity logs, closed shift cash-drawer variance archives, daily/monthly pricing settings, and manages staff user accounts, roles, and granular permissions.
- **Member & Pengunjung Publik**: Opens `costagym.ersona.site` to view a personal digital 3:4 membership card at `/member/<card_token>` and presents its QR code at reception.

## Product Purpose

Production operational platform for Costa Gym migrating the Ersona Gym localStorage demo to persistent multi-user backend infrastructure (Supabase PostgreSQL, Auth, RLS, Edge Functions) and Cloudflare edge hosting (Pages dual-domain routing + R2 media storage via JWT-verified Worker).

## Positioning

Reception-speed gym desk operations built for Indonesian fitness clubs: hands-free USB-COM serial QR check-ins with desktop notifications and audio feedback, client-side WebP media compression backed by Cloudflare R2, thermal and WhatsApp receipts, and owner-governed staff permissions separated cleanly from public member card URLs.

## Operating Context

- Frontdesk desktop runs Chrome/Edge on Windows with `admincosta.ersona.site` kept active in browser performance settings so Web Serial (`navigator.serial`) QR scans and `Notification API` popups trigger even when the tab is minimized.
- Single Cloudflare Pages project deployed from Git branch `production` serving two custom domains detected via `window.location.hostname`:
  - `costagym.ersona.site`: minimal `/` page displaying only **Costa Gym**, and `/member/<card_token>` public digital member card.
  - `admincosta.ersona.site`: authenticated staff operational application.
- Staff log in with `username` and `password` mapped automatically to `<username>@costagym.local` with email confirmation disabled.
- Bilingual UI (`id` default, `en` switcher), Indonesian Rupiah (`IDR`) currency, local date/time formatting.

## Capabilities and Constraints

- Default pricing and identifiers confirmed: daily walk-in ticket Rp 30.000, monthly membership Rp 175.000, member code sequence starting at `CST-001`, plus unique 22–24 character random `card_token` per member.
- Initial staff accounts: `owner` (role `owner`, initial password `owner123`) and `kasir` (role `kasir`, initial password `kasir123`).
- Owner creates staff accounts, switches roles (`owner` | `kasir`), and configures granular privileges (`dashboard`, `edit_transactions`, `edit_members`, `manage_pricing`, etc.) via a Supabase Edge Function using `service_role` restricted to authenticated `owner` users.
- Public `/member/<card_token>` route shows only Name, Photo, Member Code, Status, Active Period, and QR Code; Phone number and Notes are hidden.
- Member photos and QRIS proofs are compressed to WebP client-side and stored in Cloudflare R2 bucket `costagym-media` behind a Cloudflare Worker verifying Supabase Auth JWTs (with controlled public read for member card avatars or signed/proxied delivery).
- Git branch `main` must remain untouched (`gym-demo.ersona.site`); all Costa Gym production changes belong on branch `production`.

## Brand Commitments

- Brand name: **Costa Gym** (replacing every `Ersona Gym` reference and asset).
- Logo placeholder confirmed: Use a typographic `"COSTA GYM"` wordmark placeholder until the client supplies final logo artwork.
- Distinct visual identity required: New color token system in `src/index.css` (replacing `#121512` obsidian + `#A84805` copper + `#FBFBFA` canvas), new modern display/body + tabular monospace font pairing (replacing `@fontsource/plus-jakarta-sans`), and refreshed shell/card/button/badge styling tailored to Costa Gym.

## Evidence on Hand

- Existing working demo application under `src/` covering Dashboard, Visitors, Members, POS, Shift, Check-in, Receipt, and QRIS upload workflows.
- Provisioned Supabase project `Costa Gym` (`qpvfgseqxhvkeqkdtmxv`, region `ap-southeast-1`) in org `costagym`.
- Active Cloudflare zone `ersona.site` (`3c77a2619ae2db07938f652369c04960`).
- No client testimonials, external benchmarks, or final brand logo assets are provided; none may be fabricated.

## Product Principles

- **Frontdesk velocity first**: Frequent cashier actions (walk-in, QR check-in, POS checkout, shift closing) must stay fast, legible, and keyboard/touch ergonomic.
- **Strict privacy & authorization boundaries**: Public member cards never expose phone numbers or internal notes; role/permission enforcement lives in PostgreSQL RLS and Edge Functions, not UI hiding alone.
- **Explicit operational states**: Every data view surfaces genuine loading, empty, and error states alongside exact cash-drawer reconciliation math.
- **Clear domain separation**: Public member links and staff administration share one deployable bundle without leaking admin navigation or routes onto the public domain.

## Accessibility & Inclusion

- WCAG AA+ color contrast across all text (4.5:1 normal, 3:1 large text) and UI boundaries (3:1).
- Minimum 44x44px interactive touch targets across desktop and mobile breakpoints, full keyboard operability (Tab, Enter, Escape), visible `:focus-visible` indicators, and `prefers-reduced-motion` compliance.
