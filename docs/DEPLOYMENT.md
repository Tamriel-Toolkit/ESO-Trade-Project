# Running the site

The site runs on one Linux server with Docker. `docker-compose.prod.yml` starts two services:

- **web** (Caddy): the only one reachable from outside, on ports 80 and 443. It serves the built website, passes `/api` to the API, and gets and renews the HTTPS certificate by itself.
- **api** (Node.js): one process with the SQLite database and saved icons in the `data` volume. It needs outgoing internet access to fetch item icons.

The scan watcher is not part of this. Players run it on their own computers.

Run exactly one `api`. The database and the request limits belong to a single process.

## Before you start

- A Linux server with Docker, a **local** disk (not NFS or a synced folder) and free space of at least three times the database.
- A domain name pointing at it, with ports 80 and 443 open.
- A green **CI**, **Deployment** and **Dependency check** for the commit you are putting online.

## First start

```sh
git clone https://github.com/Tamriel-Toolkit/ESO-Trade-Project.git && cd ESO-Trade-Project
git checkout COMMIT
printf 'SITE_DOMAIN=market.example.com\nRELEASE=COMMIT\n' > .env
docker compose -f docker-compose.prod.yml --profile tools build
```

The API refuses to start without a verified item catalog. Download one, review what it reports, then import it with the digest it printed ([details](../backend/data-pipeline/README.md)):

```sh
docker compose -f docker-compose.prod.yml run --rm catalog fetch_and_ingest.py --output /releases/items.json
docker compose -f docker-compose.prod.yml run --rm catalog populate_sqlite.py --input /releases/items.json --manifest-sha256 DIGEST
docker compose -f docker-compose.prod.yml up --detach --wait
```

Then open the site, sign up, reload the page and check that you are still signed in.

## Updating

```sh
git fetch && git checkout NEW_COMMIT
sed -i 's/^RELEASE=.*/RELEASE=NEW_COMMIT/' .env
docker compose -f docker-compose.prod.yml build
docker compose -f docker-compose.prod.yml up --detach --wait
```

The website is briefly unavailable while the API restarts. It finishes requests in progress first. Both images carry the same release, so always update them together.

If the database needs changing, the API copies it first and logs where. See [Changing the schema](DatabaseSchema.md#changing-the-schema).

## Going back

Set `RELEASE` in `.env` to the previous commit and run `up --detach --wait` again. Its images are still on the server.

If the newer release changed the database, the older one stops with "This database is at schema version…". Then put back the copy made before the upgrade, which loses anything saved since:

```sh
docker compose -f docker-compose.prod.yml stop api
docker compose -f docker-compose.prod.yml run --rm --no-deps api sh -c 'ls /data && mkdir /data/replaced && mv /data/eso_catalog.db /data/eso_catalog.db-* /data/replaced/; cp /data/COPY.db /data/eso_catalog.db'
docker compose -f docker-compose.prod.yml up --detach --wait
```

## What the setup limits

- Both services run without root, with a read-only filesystem and limits on memory, processor use, processes and log size.
- The API's port is not published.
- Only listed files enter the images. Databases, `.env` files and tests never do.
- Visitor addresses are shortened in the web log, and request headers are left out.
- `docker compose down --volumes` deletes the database. Never use it on the real server.

Off-server backups are not set up yet (#171). Don't open the site to the public without them.

## Another web server in front

The API needs `FRONTEND_URL` set to the exact https address, and `/api` must be on that same address. `TRUST_PROXY` tells it which proxies may report a visitor's address. If it is wrong, all visitors share one request limit, or visitors can avoid it. The setup above uses `1`. If Cloudflare or a load balancer goes in front, use `2` and configure Caddy's `trusted_proxies` too.

| Topology | `TRUST_PROXY` Setting | How It Works |
|---|---|---|
| **Direct Internet-Facing** (No reverse proxy) | `false` *(default)* | Socket remote address is used. All incoming `X-Forwarded-*` headers are ignored. |
| **Single Reverse Proxy Hop** (Nginx / Caddy / ALB directly in front of Node) | `1` | Express trusts the rightmost proxy hop and derives `req.ip` from the last IP appended to `X-Forwarded-For`. Upstream spoofed headers are ignored. |
| **Dual-Hop / CDN + Proxy** (Cloudflare → Nginx → Node) | `2` | Express trusts 2 hops from the back, properly attributing the end client IP. |
| **Localhost Reverse Proxy** (Nginx on same machine) | `loopback` | Express only trusts forwarded headers when the incoming connection is from `127.0.0.1` or `::1`. |
| **Container Subnets** (Docker Bridge / Kubernetes Pods) | `loopback, 10.0.0.0/8, 172.16.0.0/12` | Express trusts forwarded headers only when arriving from private subnet addresses. |
| **Fully Isolated Private Network** | `true` | Trusts all hops. **WARNING**: Use only in air-gapped or strictly firewall-isolated networks. |

An invalid value stops the API at startup.

## Request limits

The backend applies multi-tier IP rate limits via `express-rate-limit` based on `req.ip`:

1. **General API Limiter (`/api/`)**:
   - Limit: **100 requests per minute** per client IP.
   - Headers: Returns standard `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` headers.
2. **Authentication Limiter (`/api/auth/`)**:
   - Limit: **10 attempts per minute** per client IP.
   - Purpose: Mitigates credential stuffing, password brute-forcing, and registration flooding.
3. **Batch Upload Limiter (`/api/market/upload-scans`)**:
   - Limit: **10 batch uploads per minute** per client IP.
   - Purpose: Protects SQLite transactional write pipelines from ingestion storms.

When `TRUST_PROXY` is configured correctly, rate limits apply to the genuine client's IP address rather than the reverse proxy's address.
