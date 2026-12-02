---
version: 1
slug: "src-app-jsx"
primary_target: "src/App.jsx"
related_targets: []
---

# Surface Brief: Costa Gym Operations & Public Member Card

- **Primary target:** `src/App.jsx`
- **Visitor mode:** `Operate` (staff workstation on `admincosta.ersona.site`) + minimal public views on `costagym.ersona.site`
- **Audience & job:** Frontdesk kasir and owner running daily check-ins, walk-in tickets, member registration/renewal, mini POS checkout, shift cash reconciliation, and staff permissions; gym members viewing their digital pass without leaking phone numbers or staff notes.
- **Constraints:** Two-domain routing (`costagym.ersona.site` vs `admincosta.ersona.site`), typographic `"COSTA GYM"` wordmark placeholder (R-23), strict WCAG AA+ contrast, 44px minimum touch targets, zero live-demo reset chrome.

## Direction contract

THESIS: Reception-desk speed built around a Harbor Athletic Pavilion operational terminal that replaces dark obsidian-copper demo chrome with sunlit coastal clarity and live USB-COM scanner telemetry.

OWN-WORLD: Deep Abyssal Teal (`#0B2B33`) fixed left navigation rail, Mineral Chalk (`#F3F6F6`) workspace ground, crisp white (`#FFFFFF`) 1px-ruled work panels (`#D5E0DF`), Ocean Teal (`#0F766E`) reserved strictly for primary CTAs and active selection, Buoy Amber (`#B45309`) strictly for expiring alerts and scanner readiness, paired with `Manrope` UI typography and `IBM Plex Mono` tabular numerals.

STORY: Staff sign in with username and password, immediately connect or use the desk QR scanner, verify live shift drawer balances, process visitors/members/POS in one click-through flow, and print or share digital Costa Gym receipts; owners audit finances, manage pricing, and control staff accounts and permissions.

FIRST VIEWPORT: 244px abyssal teal sidebar (`COSTA GYM` wordmark, role-filtered navigation, user footer with sign-out), sticky white topbar displaying page heading, live `Hubungkan Scanner (COM)` status control, active shift pill, and `ID/EN` switcher, opening directly onto the active operational workspace with zero decorative banners.

FORM: Harbor Athletic Pavilion (grounded candidate 3 of 7, assigned by `concept-seed`, `seed:5374ebba9adc93e0`), raised with scale contrast between headline Rupiah totals and quiet mono metadata, strict right-aligned tabular columns, explicit color+text+icon status indicators, and tight accent restraint.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
