---
name: security-privacy-architecture
description: >-
  Enforces strict privacy-first guarantees, clean code flow, project architecture
  boundaries, and security hardening across Desktop, Extension, Native Host, and Android.
  Use whenever writing or reviewing IPC, networking, permissions, storage, or release code.
---

# Security, Privacy & Clean Architecture

LyricFloat is a **100% local-first, zero-silent-telemetry** application. Every change must uphold strict security, privacy, and architectural separation.

## Non-Negotiable Rules

1. **Zero Silent Telemetry & Local-First Privacy:**
   - Never add silent analytics, third-party trackers, or background uploads.
   - Any crash or UX feedback mechanism MUST be explicitly **opt-in** or user-triggered (e.g., copy diagnostic bundle / open issue).
   - Keep `PRIVACY.md` in sync whenever permissions, hosts, or external lyrics endpoints change.
2. **Strict Electron & Transport Security:**
   - Keep `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, and strict CSP headers in every `BrowserWindow`.
   - Validate `Origin` headers on local WebSocket upgrades (`ws://127.0.0.1:29741`) to allow only `chrome-extension://`, `edge-extension://`, or missing `Origin` (non-browser local clients).
   - Validate all IPC/Pipe/WS payloads through `desktop/main/protocol.js` with size limits and schema checks.
3. **Zero Hardcoded Secrets, Machine Paths, or IDs:**
   - Never commit keystores (`*.jks`), signing passwords, API keys, `C:\`/`D:\` user paths, display IDs, or personal Chrome Extension IDs.
   - Read Android signing credentials strictly from `.gitignore`d `mobile/local.properties` or environment variables.
   - Run a portability scan before every release to confirm `0` machine-specific hits.
4. **Clean Module & Project Flow:**
   - Main process owns OS bridges, window lifecycle, settings persistence, and lyrics fetching; Renderer owns pure UI state and clock interpolation; Preload exposes minimal typed IPC methods.
   - Keep binaries/build outputs out of Git (`release/dist/*.exe` stays `.gitignore`d).
