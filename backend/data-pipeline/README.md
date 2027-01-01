# Data Pipeline

The pipeline has two deliberately separate responsibilities: a static UESP catalog and live observations from the native ESOTrade addon.

## Master catalog workflow

Use Python 3.11 with the pipeline requirements installed. Run each acquisition in a new operator-controlled release directory. Keep the normalized artifact, its digest-named manifest and the trusted acquisition log together in release storage.

```sh
cd backend
python3 data-pipeline/fetch_and_ingest.py --output /srv/eso/catalog/releases/RELEASE/items.json
```

Review the reported source range coverage, category counts, missing names and changes against the prior retrieval. Record the printed **manifest SHA-256** in your approved release record. Supply that digest from your release record when importing or restoring. A digest copied from an untrusted file alongside a download cannot establish where it came from.

```sh
python3 data-pipeline/validate_items.py --input /srv/eso/catalog/releases/RELEASE/items.json --manifest-sha256 "$APPROVED_MANIFEST_SHA256"
python3 data-pipeline/populate_sqlite.py --input /srv/eso/catalog/releases/RELEASE/items.json --db /srv/eso/data/eso_catalog.db --manifest-sha256 "$APPROVED_MANIFEST_SHA256"
```

The acquisition command reads the full configured ID range from UESP's HTTPS `minedItemSummary` export. It records every range, upstream response hash, retrieval time, normalization version, artifact hash and category count. UESP exposes no immutable revision for this query. Retaining the acquired files makes the import repeatable. A failed range, duplicate ID, invalid record or unusable full export aborts publication. UESP occasionally returns IDs with no item name. The manifest records those IDs for reconciliation. The importer excludes them from verified membership, preserving any existing linked rows. `--test`, `--limit` and partial ranges produce sample manifests that the importer rejects.

The importer checks the pinned manifest and file, requires at least 140,000 unique named source items across the configured ID range, and verifies categories and the SQLite projection of every imported item. The 140,000 floor detects truncated acquisitions relative to the 155,476-item historical baseline. Review differences at each release. An existing local export without an approved manifest needs a new acquisition before publication.

A single writer transaction publishes item upserts, `catalog_members` and `catalog_manifest` together. An error leaves the previous catalog intact. An item omitted by UESP retains its existing item row and dependent data, outside the current membership. Earlier names for source IDs updated during adoption or refresh appear in `catalog_name_changes` for operator review. Before upgrading a live database, rehearse on a SQLite backup and compare foreign keys and dependent record counts.

```sql
SELECT item_count, category_counts, source_manifest_sha256, catalog_sha256, imported_at
FROM catalog_manifest WHERE id = 1;

SELECT i.game_item_id, i.name FROM items AS i
LEFT JOIN catalog_members AS m USING (game_item_id)
WHERE m.game_item_id IS NULL ORDER BY i.game_item_id;

SELECT game_item_id, prior_name, source_name FROM catalog_name_changes
WHERE source_manifest_sha256 = :approved_manifest_sha256 ORDER BY game_item_id;
```

The acquisition on November 19, 2026 returned 156,164 distinct source IDs. Compared with the historical export, 707 IDs appeared and 19 were absent. Both acquisitions included the same 40 IDs without names. The new verified membership contained 156,124 items. All 21 extra IDs in the audited 155,497-row database matched named items in the new retrieval. These figures describe that acquisition and database.

## Scan uploader

`watcher.py` sends what the ESOTrade addon saves to the website. It needs Python 3.11, the game's file, the site's address and an upload key from Settings. It doesn't need this site's database, item catalog or any Python packages.

```bash
export ESOTRADE_AUTH_TOKEN=upload_...
export ESOTRADE_SERVER_URL=https://market.example.com   # http://localhost:5001 if not set
python3 data-pipeline/watcher.py            # keep running
python3 data-pipeline/watcher.py --once --file "/path/to/ESOTrade.lua"
python3 data-pipeline/watcher.py --status   # what is waiting, and why
```

Its files are in `%LOCALAPPDATA%\ESOTrade` (`~/.local/share/ESOTrade` elsewhere, or `ESOTRADE_HOME`):

- `uploads.db`, the queue. Records it couldn't read or the site refused are in its `rejected` table with the reason.
- `scan-backups/`, a compressed copy of each file made before its scans are cleared. They are never deleted automatically.

How it works:

- `savedvariables.py` reads the file once it has stopped changing. Everything is stored in the queue in one step before scans are cleared from the file. If anything fails, the file stays as it was and is tried again, even if it never changes.
- `sender.py` removes an upload only when the site has accounted for every record in it. Scans keep their original ID and time however late they arrive.
- Network trouble, rate limits and a busy site pause everything, with growing and slightly random delays. A refused key is not tried again until it changes. A problem with one upload doesn't hold back the others.
- Batches that are too large, or refused without saying which record is wrong, are split until the bad record is alone. Items missing from the site's catalog wait on their own.
- Uploads belong to one site and one account. If you change either, the rest wait until you change back.
- The key is only sent over https, except to this PC, and never follows a redirect.
