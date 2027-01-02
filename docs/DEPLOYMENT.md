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

- Backups are off until you set them up. Don't open the site to the public without them.

## Backups

The `backup` service copies the live database every hour while the site runs, checks the copy, then encrypts it and sends it to storage on another machine with [restic](https://restic.readthedocs.io). It keeps 24 hourly, 7 daily and 4 weekly copies and never removes the newest. Item icons are not included, since the API downloads them again.

1. Get storage that restic supports, such as Backblaze B2, any S3-compatible bucket or an SFTP server. Use a key that only reaches this bucket.
2. Create `backup.env` next to the compose file and run `chmod 600 backup.env`:

   ```ini
   RESTIC_REPOSITORY=s3:https://s3.example.com/eso-marketplace
   RESTIC_PASSWORD=a long random password
   AWS_ACCESS_KEY_ID=...
   AWS_SECRET_ACCESS_KEY=...
   BACKUP_PING_URL=https://hc-ping.com/...
   ```

3. **Save the password and storage keys somewhere other than this server.** Without the password, nobody can read the backups.
4. Set `BACKUP_PING_URL` to an hourly check at a service such as healthchecks.io. It alerts you when backups fail or stop, even if the whole server is gone. The address gets a request after each backup, and `/fail` is added after a failure.
5. Prepare the storage once, make a first backup, then keep the service on:

   ```sh
   docker compose -f docker-compose.prod.yml run --rm backup restic init
   docker compose -f docker-compose.prod.yml run --rm backup node backup/run.js once
   echo 'COMPOSE_PROFILES=backup' >> .env
   docker compose -f docker-compose.prod.yml up --detach --wait
   ```

The service shows as unhealthy when the last good backup is over two hours old. Up to an hour of changes can be lost.

### Restoring

On a new server, do the steps under [First start](#first-start) up to the build, put `backup.env` back, and skip the catalog. Use the release the backup came from, or a newer one. Then:

```sh
docker compose -f docker-compose.prod.yml stop api backup
docker compose -f docker-compose.prod.yml run --rm --no-deps backup restic snapshots
docker compose -f docker-compose.prod.yml run --rm --no-deps backup node backup/run.js restore
docker compose -f docker-compose.prod.yml up --detach --wait
```

This takes the newest backup. Add an ID from the list to choose another. The copy is checked before it replaces anything, and the old database is kept in a `replaced-…` folder in the volume. Practice this on a spare server before launch and every few months.

Accounts deleted after that backup was made come back with it. The API deletes them again when it starts, using `deleted-accounts.txt` in the data volume, which holds only account numbers and creation times. Keep that file. On a new server, copy it from the old one before starting; if it is lost, accounts deleted since the backup have to be deleted again by hand. Deleted accounts leave the backups themselves as those expire, about four weeks later.

## Email

Password resets and email confirmation need a mail service. Any that offers SMTP works. Until this is set up, people who forget their password can't get back in, and the site tells them so.

1. Get an account at a mail service and verify your domain there, including its SPF, DKIM and DMARC records. Without them, most mail lands in spam.
2. Create `mail.env` next to the compose file and run `chmod 600 mail.env`:

   ```ini
   SMTP_URL=smtps://user:password@smtp.example.com:465
   MAIL_FROM=ESO Marketplace <no-reply@market.example.com>
   ```

   Characters such as `@`, `:` and `/` in the user or password must be written as `%40`, `%3A` and `%2F`, and `$` as `%24`. For port 587, use `smtp://`; the connection is still encrypted.
3. Start the site again, create an account with your own address and open the link. Then try "Forgot your password?".

Links work once: one hour for passwords, a day for addresses. A new link can be requested every five minutes, and the whole site sends at most 200 emails an hour. Changing or resetting a password signs out every other device and removes the account's upload keys. Changing the address needs the current password and a link opened from the new inbox.

A failed email is tried three times, then logged as `Email not sent` with the mail server's code, never the address. Bounces are listed at the mail service.

## When something is wrong

Set `HEALTH_PING_URL` in `.env` to a second check at your alert service, expected every minute. The API reports there after checking that it can write to the database, that at least 200 MB of disk is free and that icons can be saved. The service alerts you when a check fails or the messages stop.

Start with `docker compose -f docker-compose.prod.yml ps`, then the log of the part that isn't healthy: `docker compose -f docker-compose.prod.yml logs --since 1h api`.

| What the log or alert says | What to do |
|---|---|
| `Only … MB of disk space left` | Delete old `*.before-v*.db` copies and `replaced-*` folders in the data volume once you no longer need them, and old images with `docker image prune -a`. Never delete `eso_catalog.db`, `-wal` or `-shm`. |
| `database` check failed | Check the disk and the owner of the data volume (user 1000). If it says malformed or damaged, stop the API and [restore a backup](#restoring). |
| `icons` check failed | Check the owner and space of `/data/icons`. The site still works, with placeholder icons. |
| `Database writer is busy` (many) | Look for a catalog import or restore still running. Uploads retry by themselves. |
| `This database is at schema version…` | An older release is running on a newer database. See [Going back](#going-back). |
| `Email not sent` | `EAUTH` means the user or password in `mail.env` is wrong. A 5xx code is a refusal; the mail service's own log says why. |
| Certificate errors in the web log | Check that the domain points here and port 80 is open. |
| `[BACKUP] Failed` | The message names the cause. Earlier backups are safe. |

**Finding one request:** an unexpected error shows the visitor a general message, and the response holds a `request_id`. Search both logs for it. The API's log has the real error. Neither log holds passwords, cookies, keys, search text or full visitor addresses.

**Numbers:** `docker compose -f docker-compose.prod.yml exec api node -e "fetch('http://127.0.0.1:5001/metrics').then(r=>r.text()).then(console.log)"` prints request counts and times, waiting and writing time for the database, icon results, sign-ins waiting or turned away (`passwords_waiting`, `passwords_total`), memory and `-wal` size in the Prometheus format. Visitors can't reach `/metrics` or `/health`.

Docker restarts the API if it stops, but not if it is only unhealthy, so a full disk doesn't cause endless restarts.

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

## Link previews

Apps such as Discord don't run scripts, so Caddy sends their requests for a build, item or set to `/api/share/...`, which answers with a small page holding the name, a summary and a picture. Everyone else gets the website. The list of apps is in `deploy/Caddyfile`. To see a preview page, run `curl -A Discordbot https://your-address/builds/1`.
