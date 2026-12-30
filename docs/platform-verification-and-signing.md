# Platform Verification & Code Signing Pipeline

This document tracks the real-device verification matrix and installer signing / notarization pipeline for MonoSwitch desktop hosts (`monoswitch-host`) and embedded installers.

## 1. CI Signing & Notarization Pipeline

`.github/workflows/build.yml` supports optional, secret-gated signing so forks and local CI continue to work without credentials while release builds can produce signed installers automatically.

### Windows (`x86_64-pc-windows-msvc`)

Configure repository secrets:

- `WINDOWS_CERT_PFX_BASE64`: Base64-encoded Authenticode `.pfx` certificate.
- `WINDOWS_CERT_PASSWORD`: Password for the `.pfx` file.

When configured, CI signs every `extension/public/installers/*.exe` with `signtool.exe` using SHA-256 digests and an RFC 3161 timestamp (`http://timestamp.digicert.com`).

Verify locally:

```powershell
signtool verify /pa /v extension\public\installers\*.exe
```

### macOS (`x86_64-apple-darwin`, `aarch64-apple-darwin`)

Configure repository secrets:

- `APPLE_DEVELOPER_ID_APP`: Signing identity name (e.g. `Developer ID Application: ...`).
- `APPLE_ID`: Apple ID email used for notarization.
- `APPLE_TEAM_ID`: 10-character Apple Developer Team ID.
- `APPLE_APP_PASSWORD`: App-specific password for `notarytool`.

When configured, CI signs embedded Mach-O executables with hardened runtime (`--options runtime --timestamp`), repacks each `.zip`, and submits it to `xcrun notarytool submit --wait`.

Verify locally:

```sh
codesign --verify --deep --strict --verbose=2 <binary>
spctl --assess --type execute --verbose <app_or_binary>
```

## 2. Real-Device Verification Matrix

| Platform | Component | Verification Item | Status |
| --- | --- | --- | --- |
| Linux X11 | `ddcutil` + Deskflow | Display DDC/CI input switch & coordinated F8/F9 handoff | Verified (Xvfb + Manjaro) |
| Linux Wayland | Portal / `ydotool` | Session detection & actionable fallback error reporting | Implemented (X11 recommended until portal InputCapture consent flow lands) |
| Windows 10/11 | Win32 DDC/CI + Deskflow | End-to-end hardware switch, installer SmartScreen prompt, native messaging registration | Pending real hardware |
| macOS 13+ | BetterDisplay CLI + Accessibility | End-to-end hardware switch, `AXIsProcessTrusted` prompt, Gatekeeper notarization | Pending real hardware |

## 3. Wayland Sender Coordination Notes

MonoSwitch detects Wayland sessions via `XDG_SESSION_TYPE` and `WAYLAND_DISPLAY` (in addition to `DISPLAY`). When a Wayland sender invokes focus coordination without an authorized portal/InputCapture backend, it fails fast with an explicit, actionable message (distinguishing portal-present, `ydotool`-present, and bare Wayland environments) rather than silently reporting success.

Next milestone for full Wayland sender parity:

1. Bind `org.freedesktop.portal.InputCapture` / `org.freedesktop.portal.RemoteDesktop` over D-Bus with persistent restore token storage.
2. Mirror X11 pairing, TLS certificate verification, and disconnect semantics across the Wayland focus handoff.
