# Contributing to Raasto

Thanks for helping! Raasto aims to stay small, fast, and obvious. Contributions that simplify are as welcome as ones that add.

## Dev setup

```bash
git clone <this-repo> raasto && cd raasto
npm install          # Node ≥ 22.12 required (see .nvmrc)
npm run dev          # Fastify API on :3000, Vite client on :5173
```

Open `http://localhost:5173`. To simulate two devices, open the same raasto in a second browser window or your phone on the same network (`http://<your-ip>:5173/...`).

## Repo layout

| Path | What lives there |
| --- | --- |
| `shared/` | Types, constants, and validation used by client **and** server — raasto-name rules and link detection live here once |
| `server/` | Fastify app; `src/app.ts` is the composition root, `src/routes/` the endpoints, `src/lib/` SSE hub, blob store, sweeper |
| `client/` | React SPA; `src/state/` holds the live-state reducer + provider, `src/components/` the UI |

## Checks

```bash
npm test             # vitest across all workspaces
npm run typecheck    # strict TS across all workspaces
npm run build        # production build must pass
```

There's also a manual end-to-end checklist in [docs/manual-e2e.md](docs/manual-e2e.md) for changes touching sync, uploads, or previews.

## Pull requests

- Keep PRs focused; describe the user-visible behavior change first.
- Add or update tests for anything with logic in it.
- Update `.env.example` and the README table when adding config.
- V1 scope intentionally excludes: accounts, E2E encryption, folders, native apps (see [ROADMAP.md](ROADMAP.md)). PRs in those directions are better opened as discussions first.

## Code style

- TypeScript strict; no `any` unless quarantined behind a cast with a reason.
- Server: never do DB work inside a streaming loop; follow the upload pipeline pattern in `routes/items.ts`.
- Client: state changes flow through the reducer; components stay presentational where possible.
