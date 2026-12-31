# ESO Trade Backend

The Express/SQLite backend serves the master item catalog, local icon cache, accounts, characters, builds, requests, and native guild-trader observations.

## Start

```bash
cd backend
npm ci
npm start
```

The default API is `http://localhost:5001`. Set configuration variables in `backend/.env`.

### Missing dependencies in a new worktree

If startup reports `Cannot find module 'dotenv'` (or another declared dependency), run the following from this worktree's `backend` directory:

```bash
npm ci
npm start
```

`npm ci` installs the versions in `package-lock.json`. Run it for every fresh clone or Git worktree; `node_modules` is ignored by Git and is not copied from your other checkout. Installing packages in the original checkout does not install them in a Codex review worktree.

## Environment Configuration

Copy `backend/.env.example` to `backend/.env`:

```bash
cp backend/.env.example backend/.env
```

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `5001` | Express HTTP server port. |
| `NODE_ENV` | `development` | Runtime mode (`development`, `production`, `test`). In production, uses secure session cookies, turns off the developer routes and requires `FRONTEND_URL`. |
| `FRONTEND_URL` | *(empty)* | The website's address, e.g. `https://esomarketplace.example.com`. Required in production. Requests from any other website are refused. |
| `TRUST_PROXY` | `false` | Express `trust proxy` configuration for reverse-proxy rate limiting (`false`, `1`, `2`, `loopback`, or CIDR subnets). |
| `DB_PATH` | `./exports/eso_catalog.db` | Path to the SQLite database. For production containers, mount a persistent volume. |
| `SESSION_TTL_HOURS` | `168` | Lifetime in hours for SQLite sessions (7 days). |
| `ENABLE_DEV_ENDPOINTS` | `false` | Enables `/api/dev/*` administrative endpoints in development. Strictly blocked in production. |
| `ESOTRADE_AUTH_TOKEN` | *(empty)* | Upload key the watcher sends scans with. Make one in Settings on the website. |

### Sign-in and upload keys

- **Website:** signing in sets an `HttpOnly`, `SameSite=Lax` cookie. The session is never in a response body or in browser storage, and the database holds only its hash. Any change needs the `X-ESO-CSRF: 1` header, which another website can't add.
- **Watcher:** an upload key goes in `Authorization: Bearer upload_…`. It works on `POST /api/market/upload-scans`, `/api/characters/upload-gear` and `/api/characters/upload-traits`, and nowhere else. A website session doesn't work on those routes.
- **Keys** are made, replaced and removed in Settings (`/api/upload-keys`). They last 90 days, an account can have five, and only the hash is stored.
- **Upgrading:** sessions and `api_key_…` tokens from before this change stop working when the server starts. Sign in again, make an upload key, set it as `ESOTRADE_AUTH_TOKEN` and restart the watcher. It keeps undelivered scans until then.

### Reverse Proxy & Rate Limiting

When deploying behind a reverse proxy (Nginx, Caddy, AWS ALB, Cloudflare):
- Set `TRUST_PROXY=1` (for a single reverse proxy hop) or `TRUST_PROXY=loopback, 10.0.0.0/8` (for container internal networks).
- If `TRUST_PROXY` is unset or `false`, all incoming requests share the proxy's IP address, which causes rate limiters (`generalLimiter` at 100 req/min, `authLimiter` at 10 req/min) to throttle all users globally.
- Direct deployments without an upstream proxy must leave `TRUST_PROXY=false` to prevent attackers from spoofing client IPs via `X-Forwarded-For`.


## Data workflows

- `python3 data-pipeline/fetch_and_ingest.py` downloads the static UESP item catalog to `exports/items.json`.
- Import the normalized export with `python3 data-pipeline/populate_sqlite.py --manifest-sha256 <approved-digest>`. The acquisition manifest, its pinned digest and the export must match. The [pipeline guide](data-pipeline/README.md) covers acquisition and verification.
- With `NODE_ENV=production`, startup checks the source manifest, category counts and the ordered digest of its SQLite item rows before initializing the application or listening. A catalog verification error stops the process. Re-run the verified import against the configured `DB_PATH`, then restart.
- A catalog refresh preserves older item IDs so existing player records remain linked. Production taxonomy, catalog browsing and catalog counts use the verified members of the latest import.
- `python3 data-pipeline/parse_esotrade_addon.py --file /path/to/ESOTrade.lua` ingests native in-game listing observations.
- `python3 data-pipeline/watcher.py` watches common `ESOTrade.lua` locations.

## Core routes

- `GET /api/items` — paginated master catalog.
- `GET /api/items/:game_item_id` — one catalog item.
- `GET /api/taxonomy` — catalog categories and subcategories.
- `GET /api/icons/:filename` — validated, cached, same-origin item image.
- `GET /api/market/listings` — native listing observations with on-demand aggregates.
- `POST /api/market/upload-scans` — authenticated native scan upload.
- `GET /api/status` — catalog and listing health summary.

Icon requests accept only a safe PNG basename. The backend downloads from the fixed UESP icon host, caches successful responses in `exports/icon-cache`, and serves a local fallback when the source is unavailable.

### SQLite storage and contention

Keep the application database on local durable storage with a writable parent directory for the WAL and shared-memory sidecars. On first open, the API and Python pipeline convert an existing rollback-journal database to WAL. Each connection verifies WAL, foreign keys, FULL synchronization, a five-second busy timeout, a 2 MiB cache target, and file-backed temporary storage.

The API upgrades the schema when it starts. To do it beforehand, run `npm run migrate`. See [Changing the schema](../docs/DatabaseSchema.md#changing-the-schema) for the rules, backups and going back.

The API admits one writer at a time, with up to 32 waiting operations and a five-second queue deadline. Reads can observe the last commit while a write is in progress. A write rejected at admission or while acquiring the SQLite write lock returns HTTP 503. An uncertain commit returns an error and the server never automatically replays the operation. Check the stored result before resubmitting a non-idempotent request after an unknown outcome.

Catalog refreshes commit atomically. The importer interrupts SQL work that exceeds its 60-second writer budget and rolls back. A failed refresh can be rerun against the same export.
