# Database Schema

## Changing the schema

The API upgrades the database before it accepts requests. `backend/migrations.js` lists the numbered changes and `_schema_migrations` records which ones a database has: version, name, checksum, time, app revision and duration.

1. Add `backend/migrations/NNNN_name.sql` with the next number and list it in `migrations.js`. Plain SQL, triggers included; no `BEGIN` or `COMMIT`.
2. Never edit a released file. Its checksum is stored in every database, and a changed file stops the API and the importer. That covers `0001_core.sql`, `listing_lifecycle.sql`, `market_offers.sql` and `price_history.sql`. `price_refresh.sql` is a query, not schema, and may change.
3. Keep the previous release working while a deployment is under way: add new columns and tables first, and remove old ones in a later release once nothing reads them.

An upgrade takes the database's write lock before it checks anything, so two processes can't both apply it. All pending changes and their records commit together or not at all. Afterwards the tables, columns, unique keys, indexes, views and triggers are compared with a new database, and anything missing stops startup with its name.

Databases from before this record existed are checked and brought up to version 1: missing columns are added and outdated indexes, views and triggers are recreated. Older table definitions are kept if every column and unique key the app needs is there.

`APP_REVISION` sets the recorded revision; without it, the backend's package version is used. The item catalog import is separate and never changes this record.

### Backups and going back

Before changing a database that has tables, the upgrade writes a copy beside it named `<database>.before-v<version>-<time>.db`. Allow free disk space for it. Copies are never deleted automatically. A copy from before version 1 can contain old account keys, so delete it once the upgrade is confirmed.

An older app refuses a newer database. To go back, stop the API and the watcher, move the database and its `-wal` and `-shm` files away, put the copy in its place and start the older app. Anything saved after the upgrade is lost.

## Catalog

### `items`

`game_item_id` is the primary key. Catalog-owned columns include `name`, `category`, `subcategory`, `rarity`, `type`, `set_name`, `icon`, `icon_url`, and JSON `metadata`. The catalog pipeline upserts these fields and never drops the table.

## Native market observations

### `guild_trader_listings` (legacy observations)

Stores listing observations captured by the native ESOTrade addon: item, server, seller, unit price (`price`), total stack price (`total_price`), quantity, stack count, guild, location, level, quality, trait, expiration, and discovery time.

Existing aggregates remain readable until their expiry or 30-day age limit. They
are not assigned fabricated ESO UIDs. Legacy aggregate replays do not refresh
discovery time or extend expiry. Install addon 1.7.0 and rescan for UID-based
freshness and purchase removal.

### UID lifecycle tables and active view (#118)

`native_listing_observations` stores one row per `(server, uid)`. ESO Id64s and
guild IDs are strings end to end, never JavaScript floating-point numbers. Each
row retains exact integer stack price, quantity, item/attribute identity,
guild/seller/location, `observed_at` (actual scan epoch seconds), and `expires_at`
(scan time plus ESO's reported seconds remaining; nullable for older captures).
Newer genuine observations refresh time; retries and out-of-order older scans do
not. Contradictory guild or immutable listing attributes reject the whole batch.

`native_listing_tombstones` records confirmed purchases by `(server, uid)`, scoped
to the captured guild. Duplicate purchase reports are idempotent. Tombstones
suppress delayed/replayed observations, even if the purchase arrives first.
They remain for 30 days plus the allowed 5-minute clock skew; events older than
30 days are ignored. A relisting with a different UID remains independent.

`native_listing_groups` contains only identity-free migration markers (not active
listings). Once UIDs take over a seller/price/quantity/attribute group, its old
aggregate cannot double-count or resurrect the group after purchases/cleanup.
Markers are retained across listing deletion for compatibility with old clients.
They carry no available stock, timestamps, or invented listing identifiers.

`guild_trader_active_listings` is the common read model for marketplace results,
counts, watchlists, personalized matches, build deals and research
matches. Typical prices are described in [PRICE_HISTORY.md](PRICE_HISTORY.md). It groups distinct active UIDs by
exact stack total, quantity, seller, guild and item attributes. Each UID expires
independently. Legacy rows are included only until replaced by UID observations.
Its negative aggregate row IDs distinguish native groups from positive legacy
row IDs; these are presentation IDs, **not** ESO listing UIDs.

Expiry and age are filtered at query time, without waiting for cleanup. Both API
and watcher physically delete listings that have expired or were last genuinely
observed **more than 30 days ago**, including legacy NULL-expiry rows. API cleanup
runs after startup and hourly; watcher cleanup runs at startup and hourly. Invalid
or missing legacy discovery dates cannot establish freshness and are removed.

The desktop-only `native_listing_outbox` stores canonical JSON batches, a payload
hash, retry count/due time, error category and an unauthorized-token fingerprint
(never the token itself). Local observations/purchases and queued deliveries
commit in the same transaction before SavedVariables can be cleared. Delivery
is retried independently of file modifications and removed only after an exact
versioned acknowledgement, or when every event is past the 30-day retention
window and cannot affect the marketplace.

Observed minimum, maximum, average, count, and value index are query-time aggregates grouped by `game_item_id` and server. They are not persisted as a second market dataset.

The desktop-only `native_listing_catalog_pending` table holds validated native
observations whose item ID is absent from `items`. Its `(server, uid)` primary key
deduplicates replays; the JSON payload preserves the newest genuine observation
and its original timing, with separate scanner metadata for eventual delivery.
There is intentionally no catalog foreign key on this holding table. It commits
atomically alongside recognized observations, purchases, and the delivery outbox.
Conflicting identities still fail validation. Every 30 seconds the watcher moves
up to 500 now-resolvable entries into the normal lifecycle and outbox in one
transaction. Purchases and expiry/30-day retention also remove pending entries,
so catalog recovery cannot resurrect unavailable stock.

## User-owned data

Accounts and sessions live in `users` and `sessions`. Character state uses `characters`, `knowledge`, `character_gear`, `character_trait_research`, and `user_inventory`. Builds use `builds`, `build_items`, and `user_saved_builds`. Public orders use `trade_requests`; users set the offered gold amount explicitly.

Foreign keys are enabled. Catalog refreshes update item metadata in place so linked rows remain intact.
