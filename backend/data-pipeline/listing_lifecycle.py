"""Native UID lifecycle and durable market delivery; never infer sales from absence."""
import hashlib
import json
import os
import re
from sqlite_policy import connect_database
import time
import urllib.error
import urllib.request
from contextlib import closing
from email.utils import parsedate_to_datetime
from pathlib import Path

RETENTION_SECONDS = 2592000
# ESO can report a new 30-day listing as a few seconds longer than 30 days.
TIME_REMAINING_DRIFT_SECONDS = 300
IMMUTABLE_FIELDS = ("guild_id", "game_item_id", "seller_name", "total_price", "quantity", "level", "quality", "trait_id")
BACKEND = Path(__file__).resolve().parent.parent


def run_statements(connection, name):
    for statement in (BACKEND / name).read_text(encoding="utf-8").split("-- @statement"):
        connection.execute(statement)


def refresh_prices(connection):
    if connection.execute("SELECT 1 FROM sqlite_master WHERE name = 'listing_price_stale'").fetchone():
        run_statements(connection, "price_refresh.sql")


def record_prices(connection, server, observations):
    """Keep every distinct listing's price, including ones too old for the marketplace."""
    for item in observations:
        connection.execute("INSERT OR IGNORE INTO listing_price_history VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", (
            server, item["uid"], item["game_item_id"], item["quality"], item["trait_id"], item["level"],
            item["total_price"] / item["quantity"], item["quantity"], item["observed_at"]))


def ensure_market_tables(connection):
    """The API owns the schema once it has recorded a version; never write to one this code does not know."""
    if connection.execute("SELECT 1 FROM sqlite_master WHERE name = '_schema_migrations'").fetchone():
        latest = max(int(file.name[:4]) for file in (BACKEND / "migrations").glob("[0-9]*.sql"))
        version = connection.execute("SELECT MAX(version) FROM _schema_migrations").fetchone()[0] or 0
        if version < latest:
            raise RuntimeError(f"The database is at schema version {version} but this needs {latest}. Run npm run migrate in backend, then import again.")
        if version > latest:
            raise RuntimeError(f"The database is at schema version {version}, which is newer than this importer. Update the project, then import again.")
        return
    columns = {row[1] for row in connection.execute("PRAGMA table_info(guild_trader_listings)")}
    if "total_price" not in columns:
        connection.execute("ALTER TABLE guild_trader_listings ADD COLUMN total_price INTEGER")
    run_statements(connection, "listing_lifecycle.sql")
    run_statements(connection, "market_offers.sql")
    run_statements(connection, "price_history.sql")


def ensure_schema(connection):
    # Schema setup precedes the data/outbox transaction; no mid-import commits.
    ensure_market_tables(connection)
    connection.execute("""CREATE TABLE IF NOT EXISTS native_listing_outbox (
        payload_hash TEXT PRIMARY KEY, payload TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        next_attempt INTEGER NOT NULL DEFAULT 0, blocked_token_hash TEXT, last_error TEXT
    )""")
    connection.execute("""CREATE TABLE IF NOT EXISTS native_listing_catalog_pending (
        server TEXT NOT NULL, uid TEXT NOT NULL, game_item_id INTEGER NOT NULL,
        observed_at INTEGER NOT NULL, payload TEXT NOT NULL, metadata TEXT NOT NULL,
        PRIMARY KEY (server, uid)
    )""")
    ensure_rejected_table(connection)
    connection.commit()


def ensure_rejected_table(connection):
    connection.execute("""CREATE TABLE IF NOT EXISTS native_listing_rejected (
        record_hash TEXT PRIMARY KEY, source TEXT NOT NULL, kind TEXT NOT NULL,
        reason TEXT NOT NULL, record TEXT NOT NULL, rejected_at INTEGER NOT NULL
    )""")


def set_aside(connection, source, rejected):
    """Keep refused records with their reason. They are never purged automatically."""
    for kind, reason, record in rejected:
        digest = hashlib.sha256(f"{source}\0{kind}\0{record}".encode()).hexdigest()
        connection.execute("INSERT OR IGNORE INTO native_listing_rejected VALUES (?, ?, ?, ?, ?, ?)",
                           (digest, source, kind, reason, record, int(time.time())))


def table_text(content, name):
    match = re.search(r'\["' + re.escape(name) + r'"\]\s*=\s*\{', content)
    if not match:
        return ""
    start = match.end()
    depth = 1
    end = start
    while depth:
        if content[end] == "{":
            depth += 1
        elif content[end] == "}":
            depth -= 1
        end += 1
    return content[start:end - 1]


def parse_records(content, rejected):
    """Return valid records; append (kind, reason, original text) for each bad one."""
    # Catalog membership is handled after validation, without losing native IDs.
    now = int(time.time())
    header = re.search(r'\["Server"\]\s*=\s*"(NA|EU)"', content)
    default_server = header.group(1) if header else "NA"

    def field(block, key, default=None):
        match = re.search(r'\["' + key + r'"\]\s*=\s*("[^"\r\n]*"|\d+)\s*(?=[,}]|$)', block)
        if not match:
            if f'["{key}"]' in block:
                raise ValueError(f"Invalid lifecycle {key}")
            return default
        value = match.group(1)
        return value[1:-1] if value.startswith('"') else int(value)

    def region(block):
        value = field(block, "Server", default_server)
        if value not in ("NA", "EU"):
            raise ValueError("Invalid lifecycle Server")
        return value

    def identity(value):
        if not isinstance(value, str) or not re.fullmatch(r"[1-9][0-9]{0,19}", value) or int(value) > 18446744073709551615:
            raise ValueError("Missing/invalid UID or GuildId; install the current ESOTrade addon")
        return value

    def number(value, name, minimum, maximum):
        if type(value) is not int or not minimum <= value <= maximum:
            raise ValueError(f"Invalid lifecycle {name}")
        return value

    def observation(block):
        observed = number(field(block, "Time"), "Time", 1, now + 300)
        uid = identity(field(block, "UID"))
        guild_id = identity(field(block, "GuildId"))
        remaining = field(block, "TimeRemaining")
        if remaining is not None:
            number(remaining, "TimeRemaining", 0, RETENTION_SECONDS + TIME_REMAINING_DRIFT_SECONDS)
            remaining = min(remaining, RETENTION_SECONDS)
        link_id = re.search(r"\|H\d+:item:(\d+):", block)
        item_id = number(int(link_id.group(1)) if link_id else field(block, "ItemId"),
                         "ItemId", 1, 2147483647)
        item = {
            "uid": uid, "guild_id": guild_id, "game_item_id": item_id, "server": region(block),
            "item_name": re.sub(r"\^[a-zA-Z]+", "", field(block, "Name", "")).strip(),
            "total_price": number(field(block, "Price"), "Price", 1, 2147483647),
            "quantity": number(field(block, "Qty", 1), "Qty", 1, 2147483647),
            "seller_name": field(block, "Seller", ""), "guild_name": field(block, "Guild", ""),
            "location": field(block, "Location", "Guild Trader"),
            "level": number(field(block, "Level", 1), "Level", 1, 1000),
            "quality": number(field(block, "Quality", 1), "Quality", 0, 5),
            "trait_id": number(field(block, "Trait", field(block, "TraitId", 0)), "Trait", 0, 60),
            "observed_at": observed, "time_remaining": remaining,
        }
        for key in ("item_name", "seller_name", "guild_name", "location"):
            if not isinstance(item[key], str) or not item[key].strip() or len(item[key]) > (300 if key in ("item_name", "location") else 160):
                raise ValueError(f"Invalid lifecycle {key}")
            item[key] = item[key].strip()
        return item

    def purchase(block):
        return {"uid": identity(field(block, "UID")), "guild_id": identity(field(block, "GuildId")), "server": region(block),
                "purchased_at": number(field(block, "Time"), "purchase Time", 1, now + 300)}

    def collect(table, kind, parse):
        records = []
        for block in re.findall(r"\{([^{}]*)\}", table_text(content, table)):
            try:
                records.append(parse(block))
            except ValueError as error:
                rejected.append((kind, str(error), block.strip()))
        return records

    return collect("Scans", "observation", observation), collect("Purchases", "purchase", purchase)


def separate_conflicts(connection, server, observations, purchases, rejected):
    """Drop records that contradict stored data or each other; keep the rest."""
    def stored_conflict(item, is_observation):
        key = (server, item["uid"])
        guilds = [row[0] for row in connection.execute("""SELECT guild_id FROM native_listing_observations WHERE server = ? AND uid = ?
            UNION SELECT guild_id FROM native_listing_tombstones WHERE server = ? AND uid = ?""", key + key)]
        row = connection.execute("SELECT payload FROM native_listing_catalog_pending WHERE server = ? AND uid = ?", key).fetchone()
        pending = json.loads(row[0]) if row else None
        if pending:
            guilds.append(pending["guild_id"])
        if any(guild != item["guild_id"] for guild in guilds):
            return "Listing UID belongs to a different guild"
        if is_observation:
            current = tuple(item[field] for field in IMMUTABLE_FIELDS)
            stored = connection.execute(f"SELECT {', '.join(IMMUTABLE_FIELDS)} FROM native_listing_observations WHERE server = ? AND uid = ?", key).fetchone()
            if (stored and stored != current) or (pending and tuple(pending[field] for field in IMMUTABLE_FIELDS) != current):
                return "Conflicting listing UID attributes"
        return None

    candidates = []
    for kind, items in (("observation", observations), ("purchase", purchases)):
        for item in items:
            reason = stored_conflict(item, kind == "observation")
            if reason:
                rejected.append((kind, reason, json.dumps(item, sort_keys=True)))
            else:
                candidates.append((kind, item))
    # When records in one file contradict each other, none of them can be trusted.
    guilds, attributes = {}, {}
    for kind, item in candidates:
        guilds.setdefault(item["uid"], set()).add(item["guild_id"])
        if kind == "observation":
            attributes.setdefault(item["uid"], set()).add(tuple(item[field] for field in IMMUTABLE_FIELDS))
    kept = {"observation": [], "purchase": []}
    for kind, item in candidates:
        reason = None
        if len(guilds[item["uid"]]) > 1:
            reason = "Conflicting listing UID guild scope"
        elif kind == "observation" and len(attributes[item["uid"]]) > 1:
            reason = "Conflicting listing UID attributes"
        if reason:
            rejected.append((kind, reason, json.dumps(item, sort_keys=True)))
        else:
            kept[kind].append(item)
    return kept["observation"], kept["purchase"]


def validate_identities(connection, server, observations, purchases):
    scopes = {}
    pending = {}
    for item in observations + purchases:
        key = item["uid"]
        if key in scopes and scopes[key] != item["guild_id"]:
            raise ValueError("Conflicting listing UID guild scope")
        scopes[key] = item["guild_id"]
        rows = connection.execute("""SELECT guild_id FROM native_listing_observations WHERE server = ? AND uid = ?
            UNION SELECT guild_id FROM native_listing_tombstones WHERE server = ? AND uid = ?""", (server, key, server, key)).fetchall()
        if any(row[0] != item["guild_id"] for row in rows):
            raise ValueError("Listing UID belongs to a different guild")
        row = connection.execute("SELECT payload FROM native_listing_catalog_pending WHERE server = ? AND uid = ?",
                                 (server, key)).fetchone()
        if row:
            pending[key] = json.loads(row[0])
            if pending[key]["guild_id"] != item["guild_id"]:
                raise ValueError("Listing UID belongs to a different guild")
    identities = {}
    immutable = IMMUTABLE_FIELDS
    for item in observations:
        existing = connection.execute("""SELECT guild_id, game_item_id, seller_name, total_price, quantity, level, quality, trait_id
            FROM native_listing_observations WHERE server = ? AND uid = ?""", (server, item["uid"])).fetchone()
        current = tuple(item[key] for key in immutable)
        if (existing and existing != current) or (item["uid"] in identities and identities[item["uid"]] != current):
            raise ValueError("Conflicting listing UID attributes")
        if item["uid"] in pending and tuple(pending[item["uid"]][key] for key in immutable) != current:
            raise ValueError("Conflicting listing UID attributes")
        identities[item["uid"]] = current


def defer_catalog_records(connection, server, observations, purchases, valid_ids, metadata=None):
    """Keep unknown items durably in the caller's ingestion transaction."""
    validate_identities(connection, server, observations, purchases)
    known, deferred = [], 0
    record_prices(connection, server, [item for item in observations if item["game_item_id"] not in valid_ids])
    for item in observations:
        if item["game_item_id"] in valid_ids:
            row = connection.execute("SELECT payload FROM native_listing_catalog_pending WHERE server = ? AND uid = ?",
                                     (server, item["uid"])).fetchone()
            if row:
                retained = json.loads(row[0])
                if retained["observed_at"] > item["observed_at"]:
                    item = retained
            known.append(item)
            continue
        # Do not silently discard an observation and clear its source file.
        connection.execute("""INSERT INTO native_listing_catalog_pending VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(server, uid) DO UPDATE SET observed_at = excluded.observed_at,
                payload = excluded.payload, metadata = excluded.metadata
            WHERE excluded.observed_at > native_listing_catalog_pending.observed_at""",
            (server, item["uid"], item["game_item_id"], item["observed_at"],
             json.dumps(item, sort_keys=True), json.dumps(metadata or {}, sort_keys=True)))
        deferred += 1
    return known, deferred


def recover_catalog_records(db_path):
    """Promote retained scans after catalog refresh, even without a file change."""
    if not os.path.exists(db_path):
        return 0
    with closing(connect_database(db_path)) as connection, connection:
        if not connection.execute("SELECT 1 FROM sqlite_master WHERE name = 'native_listing_catalog_pending'").fetchone():
            return 0

        connection.execute("BEGIN IMMEDIATE")
        purge_catalog_pending(connection)
        rows = connection.execute("""SELECT p.payload, p.metadata FROM native_listing_catalog_pending p
            JOIN items i ON i.game_item_id = p.game_item_id ORDER BY p.server, p.uid LIMIT 500""").fetchall()
        batches = {}
        for payload, metadata in rows:
            item = json.loads(payload)
            batches.setdefault((item["server"], metadata), []).append(item)
        for (server, metadata), items in batches.items():
            apply_records(connection, server, items, [])
            queue_records(connection, server, items, [], json.loads(metadata))
        return len(rows)


def apply_records(connection, server, observations, purchases):
    now = int(time.time())
    validate_identities(connection, server, observations, purchases)
    record_prices(connection, server, observations)
    for item in observations:
        if item["observed_at"] < now - RETENTION_SECONDS:
            continue
        group = (server, item["game_item_id"], item["guild_name"], item["seller_name"], item["total_price"],
                 item["quantity"], item["level"], item["quality"], item["trait_id"])
        connection.execute("INSERT OR IGNORE INTO native_listing_groups VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", group)
        expiry = item["observed_at"] + item["time_remaining"] if item["time_remaining"] is not None else None
        connection.execute("""INSERT INTO native_listing_observations
            (server, uid, guild_id, game_item_id, item_name, seller_name, total_price, quantity, guild_name, location, level, quality, trait_id, observed_at, expires_at)
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            WHERE NOT EXISTS (SELECT 1 FROM native_listing_tombstones WHERE server = ? AND uid = ?)
            ON CONFLICT(server, uid) DO UPDATE SET item_name = excluded.item_name, location = excluded.location, guild_name = excluded.guild_name,
                observed_at = excluded.observed_at, expires_at = COALESCE(excluded.expires_at, native_listing_observations.expires_at)
            WHERE excluded.observed_at > native_listing_observations.observed_at
              AND excluded.guild_id = native_listing_observations.guild_id
              AND excluded.game_item_id = native_listing_observations.game_item_id
              AND excluded.seller_name = native_listing_observations.seller_name
              AND excluded.total_price = native_listing_observations.total_price
              AND excluded.quantity = native_listing_observations.quantity
              AND excluded.level = native_listing_observations.level
              AND excluded.quality = native_listing_observations.quality
              AND excluded.trait_id = native_listing_observations.trait_id""",
            (server, item["uid"], item["guild_id"], item["game_item_id"], item["item_name"], item["seller_name"],
             item["total_price"], item["quantity"], item["guild_name"], item["location"], item["level"],
             item["quality"], item["trait_id"], item["observed_at"], expiry, server, item["uid"]))
        connection.execute("DELETE FROM native_listing_catalog_pending WHERE server = ? AND uid = ?", (server, item["uid"]))
    for item in purchases:
        if item["purchased_at"] < now - RETENTION_SECONDS:
            continue
        connection.execute("""INSERT INTO native_listing_tombstones VALUES (?, ?, ?, ?)
            ON CONFLICT(server, uid) DO UPDATE SET purchased_at = MAX(purchased_at, excluded.purchased_at)""",
            (server, item["uid"], item["guild_id"], item["purchased_at"]))
        connection.execute("DELETE FROM native_listing_observations WHERE server = ? AND uid = ?", (server, item["uid"]))
        connection.execute("DELETE FROM native_listing_catalog_pending WHERE server = ? AND uid = ?", (server, item["uid"]))


def queue_records(connection, server, observations, purchases, metadata=None):
    # Event identity and observation time remain unchanged on every retry.
    for kind, records in (("observations", observations), ("purchases", purchases)):
        for offset in range(0, len(records), 500):
            payload = json.dumps({"lifecycle_version": 1, "server": server, kind: records[offset:offset + 500], **(metadata or {})}, sort_keys=True)
            digest = hashlib.sha256(payload.encode()).hexdigest()
            connection.execute("INSERT OR IGNORE INTO native_listing_outbox (payload_hash, payload) VALUES (?, ?)", (digest, payload))


def refused_by_server(answer, sent):
    """Match every sent record to accepted or refused; anything unclear is a failure."""
    records = {"observation": sent.get("observations", []), "purchase": sent.get("purchases", [])}
    refused = answer.get("rejected") or []
    if not isinstance(refused, list) or not all(isinstance(entry, dict) for entry in refused):
        raise ValueError("Invalid lifecycle acknowledgement")
    positions = {(entry.get("kind"), entry.get("index")) for entry in refused}
    known = all(kind in records and type(index) is int and 0 <= index < len(records[kind]) for kind, index in positions)
    accepted = answer.get("accepted", 0)
    if not known or len(positions) != len(refused) or accepted + len(refused) != sum(map(len, records.values())):
        raise ValueError("Missing lifecycle acknowledgement")
    return [(entry["kind"], str(entry.get("error", "Refused by server"))[:300],
             json.dumps({**records[entry["kind"]][entry["index"]], "server": sent.get("server")}, sort_keys=True))
            for entry in refused]


def deliver_outbox(db_path, server_url, token=None, opener=None, now=None):
    token = token or os.environ.get("ESOTRADE_AUTH_TOKEN")
    if not token or not os.path.exists(db_path):
        return 0
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    now = int(time.time()) if now is None else now
    opener = opener or urllib.request.urlopen
    delivered = 0
    with closing(connect_database(db_path)) as connection:
        if not connection.execute("SELECT 1 FROM sqlite_master WHERE name = 'native_listing_outbox'").fetchone():
            return 0
        rows = connection.execute("""SELECT payload_hash, payload, attempts FROM native_listing_outbox
            WHERE (next_attempt <= ? AND blocked_token_hash IS NULL)
               OR (blocked_token_hash IS NOT NULL AND blocked_token_hash != ?)
            ORDER BY rowid LIMIT 4""", (now, token_hash)).fetchall()
        for digest, payload, attempts in rows:
            sent = json.loads(payload)
            # Old observations still add to price history. Old purchases change nothing,
            # so drop them locally rather than replaying them forever.
            purchases = sent.get("purchases", [])
            if purchases and not sent.get("observations") and all(record["purchased_at"] < now - RETENTION_SECONDS for record in purchases):
                connection.execute("DELETE FROM native_listing_outbox WHERE payload_hash = ?", (digest,))
                connection.commit()
                continue
            request = urllib.request.Request(server_url.rstrip('/') + "/api/market/upload-scans", data=payload.encode(),
                                             headers={"Content-Type": "application/json", "Authorization": "Bearer " + token})
            answer = None
            try:
                try:
                    with opener(request, timeout=10) as response:
                        ack = json.loads(response.read().decode())
                    if ack.get("success") is not True or ack.get("lifecycle_version") != 1 or type(ack.get("accepted")) is not int:
                        raise ValueError("Missing lifecycle acknowledgement")
                    refused = refused_by_server(ack, sent)
                except urllib.error.HTTPError as error:
                    refused = None
                    if error.code in (400, 409, 500, 503):
                        try:
                            answer = json.loads(error.read(1024 * 1024))
                            if error.code == 400:
                                # Retrying cannot help once the server has named every record.
                                refused = refused_by_server(answer, sent)
                        except Exception:
                            pass
                    if not refused:
                        raise
                if refused:
                    ensure_rejected_table(connection)
                    set_aside(connection, "server", refused)
                    print(f"[Market delivery] Server refused {len(refused)} record(s); they are set aside in native_listing_rejected.")
                connection.execute("DELETE FROM native_listing_outbox WHERE payload_hash = ?", (digest,))
                connection.commit()
                delivered += 1
            except Exception as error:
                code = error.code if isinstance(error, urllib.error.HTTPError) else None
                delay = min(3600, 30 * (2 ** min(attempts, 7)))
                reason = f"HTTP {code}" if code else "Network/acknowledgement failure"
                if code in (400, 409, 500, 503):
                    # Record only recognized machine codes, never echo response bodies or credentials.
                    reasons = {
                        (409, "UNKNOWN_CATALOG_ITEM"): "Catalog item pending verification",
                        (400, "INVALID_SOURCE_RECORD"): "Invalid source record",
                        (500, "SCAN_SYNC_FAILED"): "Server synchronization failed",
                        (503, "SCAN_SYNC_FAILED"): "Server busy",
                    }
                    if isinstance(answer, dict) and isinstance(answer.get("code"), str):
                        reason = reasons.get((code, answer["code"]), reason)
                if code in (429, 503):
                    retry_after = error.headers.get("Retry-After", "") if error.headers else ""
                    if retry_after.isdigit():
                        delay = max(delay, min(int(retry_after), RETENTION_SECONDS))
                    elif retry_after:
                        try:
                            delay = max(delay, min(int(parsedate_to_datetime(retry_after).timestamp()) - now, RETENTION_SECONDS))
                        except (TypeError, ValueError, OverflowError):
                            pass
                # An unauthorized token is never hammered again until it changes.
                blocked = token_hash if code in (401, 403) else None
                connection.execute("""UPDATE native_listing_outbox SET attempts = attempts + 1, next_attempt = ?,
                    blocked_token_hash = ?, last_error = ? WHERE payload_hash = ?""",
                    (now + delay, blocked, reason, digest))
                connection.commit()
                print(f"[Market delivery] Batch retained for retry ({reason}).")
                break
    return delivered


def purge_records(connection):
    count = connection.execute("""DELETE FROM guild_trader_listings WHERE
        (expires_at IS NOT NULL AND datetime(expires_at) <= datetime('now'))
        OR discovered_at IS NULL OR datetime(discovered_at) IS NULL OR datetime(discovered_at) < datetime('now', '-30 days')""").rowcount
    if connection.execute("SELECT 1 FROM sqlite_master WHERE name = 'native_listing_observations'").fetchone():
        count += connection.execute("""DELETE FROM native_listing_observations WHERE
            (expires_at IS NOT NULL AND expires_at <= CAST(strftime('%s', 'now') AS INTEGER))
            OR observed_at < CAST(strftime('%s', 'now') AS INTEGER) - 2592000""").rowcount
        connection.execute("DELETE FROM native_listing_tombstones WHERE purchased_at < CAST(strftime('%s', 'now') AS INTEGER) - 2592300")
    purge_catalog_pending(connection)
    refresh_prices(connection)
    return count


def purge_catalog_pending(connection):
    if connection.execute("SELECT 1 FROM sqlite_master WHERE name = 'native_listing_catalog_pending'").fetchone():
        connection.execute("""DELETE FROM native_listing_catalog_pending
            WHERE observed_at < CAST(strftime('%s', 'now') AS INTEGER) - 2592000
            OR (json_extract(payload, '$.time_remaining') IS NOT NULL
                AND observed_at + json_extract(payload, '$.time_remaining') <= CAST(strftime('%s', 'now') AS INTEGER))
            OR EXISTS (SELECT 1 FROM native_listing_tombstones t
                WHERE t.server = native_listing_catalog_pending.server AND t.uid = native_listing_catalog_pending.uid)""")
