# Native Messaging Specification — LyricFloat

## 1. Architecture: Stdio Host Shim + Windows Named Pipe

Chrome communicates with Native Messaging hosts using `stdin` and `stdout` with a **4-byte unsigned little-endian (`uint32LE`) length header** followed by UTF-8 JSON (max 1 MB from host to Chrome, 64 MB from Chrome to host).

Because Electron's GUI binary cannot reliably act as a raw `stdio` Native Messaging host on Windows, LyricFloat uses a **lightweight Native Messaging Host Shim** (`native-host/host.js`, packaged as `lyricfloat-host.exe` for release or invoked via `host.bat` in development).

```text
Chrome Extension (SW)
   │  4-byte LE + JSON (stdin/stdout)
   ▼
lyricfloat-host.exe (Node.js stdio shim)
   │  Newline-delimited JSON (NDJSON)
   ▼
\\.\pipe\lyricfloat-ipc (Windows Named Pipe Server in Electron Main)
```

## 2. Native Messaging Host Manifest (`com.lyricfloat.host.json`)

Installed to `%LOCALAPPDATA%\LyricFloat\com.lyricfloat.host.json` (or app install directory):

```json
{
  "name": "com.lyricfloat.host",
  "description": "LyricFloat Native Messaging Host",
  "path": "C:\\Users\\<USER>\\AppData\\Local\\LyricFloat\\lyricfloat-host.exe",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://<EXTENSION_ID>/"
  ]
}
```
- **Dev mode note:** Unpacked Chrome extensions generate a deterministic ID if `"key"` is set in `manifest.json` or can be updated in `com.lyricfloat.host.json` during setup.

## 3. Windows Registry Registration

Register under **Current User (`HKCU`)** so no UAC/Administrator elevation is required:
- **Registry Key:** `HKEY_CURRENT_USER\Software\Google\Chrome\NativeMessagingHosts\com.lyricfloat.host`
- **Default Value (`REG_SZ`):** Full path to `com.lyricfloat.host.json` (e.g., `C:\Users\<USER>\AppData\Local\LyricFloat\com.lyricfloat.host.json`).
- **Installer/Uninstaller Responsibility:** The Windows installer (NSIS / Electron Builder custom script) must create this key on install and remove it cleanly on uninstall.

## 4. Host Shim Framing & Pipe Protocol

### 4.1 Reading Chrome `stdin`
- `process.stdin` may deliver partial chunks or multiple messages in a single `data` event.
- The shim MUST maintain an internal `Buffer` accumulator:
  1. Wait until `buffer.length >= 4`.
  2. Read `msgLen = buffer.readUInt32LE(0)`.
  3. Guard against malformed/oversized frames: if `msgLen === 0 || msgLen > 65536`, log error and exit cleanly.
  4. Wait until `buffer.length >= 4 + msgLen`.
  5. Slice `jsonBytes = buffer.subarray(4, 4 + msgLen)`, advance `buffer = buffer.subarray(4 + msgLen)`, parse JSON, validate schema, and forward to Named Pipe.

### 4.2 Writing to Chrome `stdout`
```javascript
function sendToChrome(obj) {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  process.stdout.write(Buffer.concat([header, payload]));
}
```

### 4.3 Named Pipe (`\\.\pipe\lyricfloat-ipc`) Connection Management
- **Electron Main** creates `net.createServer(...)` listening on `\\.\pipe\lyricfloat-ipc`.
- **Host Shim** connects via `net.connect('\\\\.\\pipe\\lyricfloat-ipc')`.
- **If Electron is not running:** Pipe connection fails (`ENOENT` / `ECONNREFUSED`). The shim buffers only the **latest** `PLAYBACK_STATE` message (dropping stale intermediate ticks), notifies Chrome `{ v: 1, type: "HOST_STATUS", electronConnected: false }`, and retries every `2000 ms` (up to `10000 ms` backoff).
- **Graceful Shutdown:** When Chrome closes the port (`stdin` `end`/`close`), the shim closes the Named Pipe socket and exits with code `0`.

## 5. Schema Validation at the Boundary

Both `host.js` and Electron's Named Pipe server MUST reject any message that:
- Exceeds `16 KB`.
- Fails `JSON.parse`.
- Missing `v === 1` or unknown `type`.
- Has non-string `title`/`artist` or string length `> 512` chars.
- Has negative or non-finite `durationMs` / `positionMs`.
