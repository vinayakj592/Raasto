# Raasto

**Raasto is an open-source, browser-based raasto for moving anything between your devices using a simple URL.**

Open `your-host/vinayak` on your laptop. Open the same link on your phone. Drop a file, paste a screenshot, or add some text on either — it appears on the other instantly. No accounts, no pairing, no QR codes, no apps.

> Open one link. Put anything there. Access it from another device.

<!-- TODO: screenshot / GIF of a raasto syncing between a laptop and phone -->

## What it does

- **Drop anything** — drag files (any type, many at once) onto the page
- **Paste anything** — `Ctrl/Cmd+V` pastes text, screenshots, or URLs; each becomes the right kind of item automatically
- **Live sync** — every device with the raasto open sees changes instantly (server-sent events)
- **Smart items** — files, images, links, and text are auto-classified, with filters and previews (images, video, audio, syntax-highlighted code)
- **Direct transfer** — two devices on the same raasto can send files straight to each other over WebRTC; the bytes never touch the server
- **Temporary by design** — raastos clear themselves after a period of inactivity (72h by default); this is a hand-off point, not cloud storage

## Quick start

### Docker (recommended)

```bash
git clone <this-repo> raasto && cd raasto
docker compose up -d
```

Raasto is now on `http://localhost:3000`. Put your HTTPS reverse proxy in front for real use (see below).

### Local development

Requires Node.js ≥ 22.12.

```bash
npm install
npm run dev        # server on :3000, client (vite) on :5173
```

Open `http://localhost:5173`. The Vite dev server proxies `/api` to the backend.

```bash
npm test           # all workspaces
npm run typecheck  # all workspaces
npm run build      # production build (client + server)
npm start          # run the production build
```

## Configuration

All configuration is via environment variables — see [.env.example](.env.example).

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | Listen address |
| `DATA_DIR` | `./data` (`/data` in Docker) | SQLite DB + uploaded files |
| `MAX_FILE_SIZE_MB` | `100` | Per-file upload cap (enforced mid-stream) |
| `MAX_RAASTO_TOTAL_SIZE_MB` | `500` | Total size cap per raasto |
| `MAX_TEXT_LENGTH` | `100000` | Max characters per text/link item |
| `MAX_ITEMS_PER_RAASTO` | `500` | Item count cap per raasto |
| `RETENTION_HOURS` | `72` | Idle time before a raasto is deleted |
| `SWEEP_INTERVAL_MINUTES` | `10` | Expiry sweeper interval |
| `RATE_LIMIT_MAX` | `300` | Requests/minute/IP |
| `UPLOAD_RATE_LIMIT_MAX` | `60` | Item creations/minute/IP |
| `PIN_RATE_LIMIT_MAX` | `10` | PIN attempts/minute/IP (claim/unlock/change) |
| `LINK_PREVIEWS` | `true` | Fetch titles/favicons for pasted links (the server's only outbound requests) |
| `TRUST_PROXY` | `false` | Set `true` behind a reverse proxy |
| `ALLOW_PLAIN_HTTP` | `false` | Set `true` only when served over `http://` — see below |
| `P2P` | `true` | Direct device-to-device transfer |
| `STUN_URLS` | Google STUN | Comma-separated; empty means same-network only |
| `TURN_URL` / `TURN_USERNAME` / `TURN_PASSWORD` | — | Optional relay for un-connectable pairs |
| `SIGNAL_RATE_LIMIT_MAX` | `600` | Signalling requests/minute/IP |
| `LOG_LEVEL` | `info` | pino log level |

### Direct transfer

When two devices have the same raasto open, dropping a file offers to send it
straight to the other device instead of adding it to the raasto. The bytes go
over a WebRTC data channel: they never reach the server, never touch the disk,
never count against the raasto's quota, and are not subject to the file size
limit. On one network the connection is a direct local one — no STUN, no
relay, nothing but the two devices.

The server's whole role is to tell two tabs that the other exists and pass the
handshake between them. `POST /api/raastos/:name/signal` caps payloads at 64 KB
so the relay can never be used to move real data, and a locked raasto refuses
signalling like it refuses everything else.

Set `STUN_URLS=` (empty) to remove the last external dependency, at the cost of
cross-network transfers. Set `P2P=false` to turn the whole thing off; the UI
stops offering it.

### Serving over plain HTTP

Raasto assumes it sits behind HTTPS, so it sends HSTS and a CSP with
`upgrade-insecure-requests`. Reach it over `http://` — a LAN address, a phone
pointed at your dev machine — and the browser dutifully upgrades every
`/assets/*.js` request to `https://` on a port with no TLS. The page renders
blank with nothing in the console to explain it.

Set `ALLOW_PLAIN_HTTP=true` for those setups. It changes nothing else: the
CSP still confines scripts, frames and connections to the origin. Leave it
`false` on anything public.

## Deploying behind a reverse proxy

Raasto should run behind HTTPS. Any proxy works; it must not buffer server-sent events.

**Caddy**

```caddy
raasto.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

Caddy handles SSE and HTTPS automatically.

**nginx**

```nginx
server {
    server_name raasto.example.com;
    listen 443 ssl http2;
    # ... your TLS config ...

    client_max_body_size 110m;          # ≥ MAX_FILE_SIZE_MB

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_http_version 1.1;
        proxy_buffering off;             # required for live updates (SSE)
        proxy_read_timeout 3600s;        # keep event streams alive
    }
}
```

Set `TRUST_PROXY=true` so rate limiting sees real client IPs.

## Security model

Read this before hosting a public instance:

- **A raasto URL is the only credential.** Anyone who has (or guesses) the link can view, add, and delete its contents. The UI says this plainly. Use the random-name suggestion for harder-to-guess URLs.
- Raastos are never listed or indexed anywhere; names are unlisted but guessable by design.
- Uploads are size-capped, rate-limited, and quota'd per raasto.
- Uploaded content is never served executable: MIME types come from magic-byte sniffing (client claims are ignored for rendering decisions), HTML/SVG uploads are re-served as plain text, and every file response carries `X-Content-Type-Options: nosniff` plus a sandboxing `Content-Security-Policy`.
- Everything expires. Raasto is not storage.

Found a vulnerability? See [SECURITY.md](SECURITY.md).

## Architecture

npm-workspaces monorepo, one deployable process:

```
shared/   TypeScript types + validation shared by both sides
server/   Fastify (TypeScript) — REST API, SSE hub, SQLite (better-sqlite3), disk blobs
client/   React + Vite (TypeScript) — SPA served by the same server in production
```

- **Real-time:** SSE per raasto; clients refetch a snapshot on every (re)connect and de-duplicate events with a per-raasto sequence number — no event log needed.
- **Storage:** metadata in SQLite (WAL), file blobs on disk under `DATA_DIR/blobs/<raasto>/<item>`. Expiring a raasto is one `rm -rf`.
- **Uploads:** streamed to a temp file with mid-stream size enforcement, sniffed with [file-type](https://github.com/sindresorhus/file-type), then atomically renamed into place.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The [roadmap](ROADMAP.md) lists where the project is headed — end-to-end encryption, image thumbnails, and more.

## License

[MIT](LICENSE)
