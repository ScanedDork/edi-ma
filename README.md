# Edi ma

An open-source, account-free, 100% local video editor that runs entirely
in your browser. Cut, crop, caption, color-grade, mix and export — your
files never leave the device unless you choose to host them yourself.

**🔗 Live demo:** https://scaneddork.github.io/edi-ma/
(GitHub Pages can't send COOP/COEP headers, so the demo runs the
single-threaded FFmpeg core. Self-host with those headers — see below —
for the 2–4× faster multithreaded core.)

Built with TanStack Start, React 19, Vite, Tailwind, and
[`ffmpeg.wasm`](https://github.com/ffmpegwasm/ffmpeg.wasm). Multithreaded
FFmpeg (`@ffmpeg/core-mt`) is loaded automatically when the browser
exposes `SharedArrayBuffer` (cross-origin isolated).

> **Creator:** Ramar Ranjeet Skanda
> · GitHub: [@ScanedDork](https://github.com/ScanedDork)
> · Portfolio: [ranjeetskanda.com](https://ranjeetskanda.com)

## Features

- Multi-format import (MP4, WebM, MOV, MKV, MP3, WAV, PNG, JPG, GIF)
- Trim, cut, crop, rotate, speed, reverse, fade, denoise, stabilize
- Text and image overlays (with start/end times)
- Concat / picture-in-picture / chroma key
- Color grade + filter presets
- Multi-track timeline: V1/V2, A1/A2, T1/T2 with drag, zoom, snap, split, ripple delete
- Per-clip audio gain mixdown (`adelay + amix`)
- Auto-caption skeleton (local silence detection)
- Replayable edit recipes (`.chop.json`) — version-control your edits
- **Flexible storage** (see below)
- Installable PWA, offline shell, service worker
- Keyboard shortcuts (`?` for help)

## Storage backends

Pick one from the **⚙ STORAGE** dialog in the header:

| Mode             | Behavior                                                              |
|------------------|-----------------------------------------------------------------------|
| Browser Memory   | Nothing is persisted. Reloading clears everything. Best for privacy.  |
| Local Storage    | Default. ~500 MB cap in IndexedDB. Restored on next visit.            |
| Dedicated Server | Self-hosted REST endpoint. Multi-device, unlimited.                   |

### Dedicated server protocol

The client speaks a tiny REST contract — implement it in any language.

```
GET    {base}/library            → [{ id, name, createdAt }, ...]
GET    {base}/blob/{id}          → raw bytes (any media MIME)
PUT    {base}/blob/{id}          → body = raw bytes
                                   headers: content-type, x-name, x-created-at
DELETE {base}/library            → clear all
```

Optional `Authorization: Bearer <token>` is forwarded when set in the
storage dialog. CORS must allow the origin you serve Edi ma from.

A minimal Node reference server fits in ~40 lines using `express` +
`fs.promises`. See `examples/server.md` (or roll your own).

## Performance

- **Single-threaded fallback**: baseline FFmpeg speed.
- **Multithreaded core**: 2–4× faster encodes. Enabled automatically when
  the page is served with `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: credentialless` headers (the bundled
  Cloudflare Worker entry sets these).

The header `FFMPEG` badge shows `·MT` when multithreading is active.

## Architecture

```
src/
  routes/index.tsx           ← main editor shell
  components/editor/         ← Preview, Timeline, Waveform, Operations, StorageSettings…
  lib/
    ffmpeg-client.ts         ← singleton FFmpeg loader, SAB-aware
    operations.ts            ← all ffmpeg recipes (cut, crop, mix, captions…)
    recipe.ts                ← serializable, replayable edit history
    persistence.ts           ← memory / IndexedDB / server backends
    media.ts                 ← MediaItem
  server.ts                  ← SSR error wrapper + COOP/COEP/CORP headers
public/
  sw.js / manifest.webmanifest ← PWA shell
```

## Local development

```bash
bun install
bun run dev
```

Open http://localhost:5173. The first edit downloads the FFmpeg core
(~31 MB) and caches it via the service worker.

## Self-hosting

Edi ma is a static SPA + edge worker. You can host the published bundle
on any platform that supports the COOP/COEP headers (Cloudflare Pages,
Vercel, Netlify, Nginx, Caddy). For multithreaded ffmpeg, ensure these
response headers are set:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: credentialless
Cross-Origin-Resource-Policy: cross-origin
```

## Contributing

Issues and PRs welcome at <https://github.com/ScanedDork>.
Please keep the codebase dependency-light and SSR-safe.

## License

MIT © Ramar Ranjeet Skanda
