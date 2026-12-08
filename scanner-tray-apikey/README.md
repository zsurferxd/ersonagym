# Costa Gym Scanner Tray (.NET 8)

Background tray app that turns a USB-HID barcode/QR scanner into an automatic member check-in device. Scanner keystrokes are swallowed so they never reach WhatsApp/Excel, then the member token is sent to Supabase RPC `record_member_visit_by_token`.

Compatible with the web app contract:

- Token extraction identical to `extractMemberToken()` in `src/utils/scannerService.js`.
- Login: `username` → `username@costagym.local` via Supabase Auth (`src/repositories/authRepo.js`).
- Check-in: `record_member_visit_by_token(p_token_or_code, p_method='qr', p_force=false)` (`src/repositories/memberRepo.js`).
- Result statuses handled: `checked_in`, `already_checked_in`, `expired`, `not_found`.

## 1. Prerequisite on the backend

The RPC requires an **active staff account** (`private.is_active_staff()`). Create a dedicated account for the reception PC:

1. Login to `https://admincosta.ersona.site` as Owner.
2. Owner Dashboard → Akun Karyawan → create e.g. `scanner`, role `Staff`, active.

Use that username/password in the app settings. Do **not** put a `service_role` key in the app; only the publishable key.

## 2. Build

Requires the **.NET 8 SDK**.

```powershell
cd scanner-tray
dotnet build -c Release
dotnet run --project CostaGym.ScannerTray.csproj
```

Self-check the token parser and device-name parsing without a scanner:

```powershell
dotnet run --project CostaGym.ScannerTray.csproj -- --selftest
```

### Publish a single .exe

Self-contained (runs on any Windows 10/11 x64, no runtime install):

```powershell
dotnet publish CostaGym.ScannerTray.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -o publish
```

Output: `scanner-tray/publish/CostaGym.ScannerTray.exe`.

## 3. First run

1. Launch the exe. Tray icon appears (teal `CG`).
2. Right-click → **Pengaturan...**: Supabase URL, publishable key, username, password. Press **Tes Login** (it validates login + active staff without writing a visit).
3. Right-click → **Kenali scanner** (scan 1 kartu). The app learns the scanner's USB device once and remembers it in `config.json`. The card you scan during learning is also recorded.
4. Right-click → **Jalankan saat Windows menyala** to register auto-start (`HKCU\...\Run`).
5. Scan a card. A popup appears with the result and the member photo.

Config and logs: `%APPDATA%\CostaGymScanner\` (`config.json`, `scanner.log`). The password is encrypted with Windows DPAPI (current user) — copying `config.json` to another PC/user invalidates it.

## 4. How scanner detection and suppression work

- A hidden Raw Input window (`RIDEV_INPUTSINK`) reports which physical keyboard produced each key. The **Kenali scanner** step stores the scanner's VID/PID once.
- A global low-level keyboard hook (`WH_KEYBOARD_LL`) reads every keystroke. Only keys whose Raw Input device matches the learned VID/PID arm suppression. Human typing is never classified by speed, so the admin can type as fast as they like.
- The scan's first key is let through (the hook runs before Raw Input identifies the device). From the next key on, the burst is swallowed until `Enter`. With **Tahan ketikan scanner** off, all keys pass through but the scan is still recorded.
- The token is extracted exactly like `extractMemberToken()` and sent to Supabase. Results are shown in a small always-on-top popup (member photo when available) instead of the Windows balloon tip, which can be muted by the OS.

Known limits (verify on the actual reception PC):

- The **first key** of a scan can reach the focused window, because the device is only known once Raw Input delivers that key. Subsequent keys are suppressed.
- A window running **elevated** (as administrator) cannot be blocked by a non-elevated app (Windows UIPI). Run the tray app and target apps at the same integrity level.
- Characters are mapped as **US QWERTY**. If the scanner is configured to a non-US keyboard layout, punctuation/case may be wrong.
- Learning expects one fast scan ending with `Enter`. If it fails, repeat **Kenali scanner** and scan again; a very slow scanner may not be learnable.
- The app does not create a visit on expired cards (same as the web app): it warns instead. Use the admin page/app if a forced visit is needed.
