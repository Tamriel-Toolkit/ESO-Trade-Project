"""Disposable SQLite/SavedVariables fixtures and simulated HTTP; no live data."""
import gzip
import io
import json
import os
import sqlite3
import tempfile
import time
import unittest
import urllib.error
from contextlib import closing
from pathlib import Path
from unittest import mock

import listing_lifecycle as lifecycle
import parse_esotrade_addon as parser
import watcher


class LifecycleTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="eso-lifecycle-tests-")
        self.addCleanup(self.temp.cleanup)
        self.db = str(Path(self.temp.name) / "test.db")
        self.saved = Path(self.temp.name) / "ESOTrade.lua"
        self.now = int(time.time())
        self.connection = sqlite3.connect(self.db)
        self.addCleanup(self.connection.close)
        self.connection.executescript("""
            CREATE TABLE items (game_item_id INTEGER PRIMARY KEY);
            INSERT INTO items VALUES (123);
            CREATE TABLE guild_trader_listings (
                id INTEGER PRIMARY KEY, game_item_id INTEGER, item_name TEXT, server TEXT,
                seller_name TEXT, price REAL, total_price INTEGER, quantity INTEGER, active_stacks INTEGER,
                guild_name TEXT, location TEXT, level INTEGER, quality INTEGER, trait_id INTEGER,
                expires_at TEXT, discovered_at TEXT
            );
        """)
        lifecycle.ensure_schema(self.connection)
        patch = mock.patch.object(parser, "DEFAULT_DB_PATH", self.db)
        patch.start(); self.addCleanup(patch.stop)
        patch = mock.patch.dict(os.environ, {"ESOTRADE_AUTH_TOKEN": ""})
        patch.start(); self.addCleanup(patch.stop)
        patch = mock.patch("sys.stdout", io.StringIO())
        patch.start(); self.addCleanup(patch.stop)

    def scan(self, uid="101", captured=None, remaining=86400):
        captured = self.now if captured is None else captured
        expiry_field = '' if remaining is None else f', ["TimeRemaining"] = {remaining}'
        return (f'{{ ["UID"] = "{uid}", ["GuildId"] = "88", ["ItemId"] = 123, ["Name"] = "Test Item", '
                f'["Price"] = 744, ["Qty"] = 200, ["Seller"] = "@Test", ["Guild"] = "Test Guild", '
                f'["Time"] = {captured}, ["Trait"] = 3{expiry_field} }}')

    def import_file(self, scans=(), purchases=()):
        content = ('ESOTradeVars = { ["Scans"] = {' + ','.join(scans) + '}, ["Purchases"] = {'
                   + ','.join(purchases) + '}, ["Gear"] = {}, ["TraitResearch"] = {} }')
        self.saved.write_text(content, encoding="utf-8")
        parser.parse_and_sync_esotrade(str(self.saved))
        return content

    def purchase(self, uid="101"):
        return f'{{ ["UID"] = "{uid}", ["GuildId"] = "88", ["Time"] = {self.now} }}'

    def active(self):
        return self.connection.execute("SELECT active_stacks, price, total_price FROM guild_trader_active_listings").fetchall()

    def outbox_count(self):
        return self.connection.execute("SELECT COUNT(*) FROM native_listing_outbox").fetchone()[0]

    def test_importer_only_writes_to_a_schema_version_it_knows(self):
        self.connection.execute("CREATE TABLE _schema_migrations (version INTEGER PRIMARY KEY)")
        for version, message in ((0, "npm run migrate"), (999, "newer than this importer")):
            self.connection.execute("DELETE FROM _schema_migrations")
            self.connection.execute("INSERT INTO _schema_migrations VALUES (?)", (version,))
            with self.assertRaisesRegex(RuntimeError, message):
                lifecycle.ensure_schema(self.connection)
        latest = max(int(file.name[:4]) for file in (lifecycle.BACKEND / "migrations").glob("[0-9]*.sql"))
        self.connection.execute("UPDATE _schema_migrations SET version = ?", (latest,))
        lifecycle.ensure_schema(self.connection)

    def test_partial_searches_and_reloads_preserve_individual_stacks(self):
        self.import_file([self.scan("101"), self.scan("102"), self.scan("103")])
        self.import_file([self.scan("101")])
        self.import_file([self.scan("101"), self.scan("102")])
        self.assertEqual([(3, 3.72, 744)], self.active())
        self.assertEqual(3, self.connection.execute("SELECT COUNT(*) FROM native_listing_observations").fetchone()[0])

    def test_purchase_only_and_stale_scan_replay_are_idempotent(self):
        self.import_file([self.scan("101"), self.scan("102")])
        self.import_file([], [self.purchase()])
        self.import_file([], [self.purchase()])
        self.import_file([self.scan("101")])
        self.assertEqual([(1, 3.72, 744)], self.active())
        self.assertEqual(1, self.connection.execute("SELECT COUNT(*) FROM native_listing_tombstones").fetchone()[0])
        self.assertIn('["Purchases"] = {}', self.saved.read_text(encoding="utf-8"))

    def test_age_and_eso_remaining_time_do_not_refresh_on_delayed_import(self):
        self.import_file([self.scan(captured=self.now - 3600, remaining=3700)])
        self.assertEqual((self.now - 3600, self.now + 100), self.connection.execute("SELECT observed_at, expires_at FROM native_listing_observations").fetchone())
        self.import_file([self.scan(captured=self.now - 7200, remaining=2592000)])
        self.assertEqual((self.now - 3600, self.now + 100), self.connection.execute("SELECT observed_at, expires_at FROM native_listing_observations").fetchone())
        self.import_file([self.scan("102", captured=self.now - 2592001, remaining=None)])
        self.assertEqual(1, self.connection.execute("SELECT COUNT(*) FROM native_listing_observations").fetchone()[0])

    def test_watcher_removes_30_day_native_and_unknown_expiry_legacy_rows(self):
        self.import_file([self.scan(remaining=None)])
        self.connection.execute("UPDATE native_listing_observations SET observed_at = ?", (self.now - 2592001,))
        self.connection.execute("INSERT INTO guild_trader_listings (id, discovered_at) VALUES (1, datetime('now', '-31 days'))")
        self.connection.commit()
        self.assertEqual([], self.active())
        self.assertEqual(2, watcher.purge_expired_listings(self.db))
        self.assertEqual(0, self.connection.execute("SELECT COUNT(*) FROM native_listing_observations").fetchone()[0])
        self.assertEqual(0, self.connection.execute("SELECT COUNT(*) FROM guild_trader_listings").fetchone()[0])

    def test_outbox_survives_file_clear_and_restart_and_only_deletes_on_exact_ack(self):
        self.import_file([self.scan()])
        self.assertIn('["Scans"] = {}', self.saved.read_text(encoding="utf-8"))
        self.assertEqual(1, self.outbox_count())
        # A fresh process can retry from disk; no SavedVariables rewrite needed.
        def lost_ack(request, **kwargs):
            raise TimeoutError("server committed, response lost")
        lifecycle.deliver_outbox(self.db, "https://example.invalid", "test-token", lost_ack, self.now)
        self.assertEqual(1, self.outbox_count())
        calls = []
        def acknowledged(request, **kwargs):
            calls.append(json.loads(request.data))
            return io.BytesIO(b'{"success":true,"lifecycle_version":1,"accepted":1}')
        self.assertEqual(0, lifecycle.deliver_outbox(self.db, "https://example.invalid", "test-token", acknowledged, self.now + 29))
        self.assertEqual(1, lifecycle.deliver_outbox(self.db, "https://example.invalid", "test-token", acknowledged, self.now + 30))
        self.assertEqual(self.now, calls[0]["observations"][0]["observed_at"])
        self.assertEqual(0, self.outbox_count())

    def test_unacknowledged_catalog_and_validation_failures_remain_visible_for_retry(self):
        self.import_file([self.scan()])
        for attempt, (status, code, reason) in enumerate([
                (409, "UNKNOWN_CATALOG_ITEM", "Catalog item pending verification"),
                (400, "INVALID_SOURCE_RECORD", "Invalid source record"),
                (503, "SCAN_SYNC_FAILED", "Server busy")]):
            response = io.BytesIO(json.dumps({"code": code, "error": "private details"}).encode())
            error = urllib.error.HTTPError("https://example.invalid", status, "", {}, response)
            opener = mock.Mock(side_effect=error)
            lifecycle.deliver_outbox(self.db, "https://example.invalid", "test-token", opener, self.now + attempt * 3600)
            self.assertEqual((reason,), self.connection.execute("SELECT last_error FROM native_listing_outbox").fetchone())
            self.assertEqual(1, self.outbox_count())

    def test_auth_rate_limit_and_bad_ack_leave_durable_records_without_retry_storm(self):
        self.import_file([], [self.purchase()])
        unauthorized = mock.Mock(side_effect=urllib.error.HTTPError("https://example.invalid", 401, "Unauthorized", {}, None))
        lifecycle.deliver_outbox(self.db, "https://example.invalid", "old-token", unauthorized, self.now)
        lifecycle.deliver_outbox(self.db, "https://example.invalid", "old-token", unauthorized, self.now + 3600)
        self.assertEqual(1, unauthorized.call_count)
        limited = mock.Mock(side_effect=urllib.error.HTTPError("https://example.invalid", 429, "Limit", {"Retry-After": "120"}, None))
        lifecycle.deliver_outbox(self.db, "https://example.invalid", "new-token", limited, self.now + 60)
        lifecycle.deliver_outbox(self.db, "https://example.invalid", "new-token", limited, self.now + 179)
        self.assertEqual(1, limited.call_count)
        bad_ack = mock.Mock(side_effect=lambda *a, **k: io.BytesIO(b'{"success":true}'))
        lifecycle.deliver_outbox(self.db, "https://example.invalid", "new-token", bad_ack, self.now + 180)
        self.assertEqual(1, self.outbox_count())
        self.assertNotIn("token", self.connection.execute("SELECT last_error FROM native_listing_outbox").fetchone()[0])

    def test_database_or_queue_failure_retains_whole_file_and_rolls_back(self):
        content = 'ESOTradeVars = { ["Scans"] = {' + self.scan() + '} }'
        self.saved.write_text(content, encoding="utf-8")
        with mock.patch.object(parser, "queue_records", side_effect=sqlite3.OperationalError("disk full")):
            with self.assertRaisesRegex(RuntimeError, "Scans were retained"):
                parser.parse_and_sync_esotrade(str(self.saved))
        self.assertEqual(content, self.saved.read_text(encoding="utf-8"))
        self.assertEqual([], self.active())
        self.assertEqual(0, self.outbox_count())

    def test_changed_source_is_not_cleared(self):
        self.saved.write_text('ESOTradeVars = { ["Scans"] = {' + self.scan() + '} }', encoding="utf-8")
        self.assertFalse(parser.reset_esotrade_scans_on_disk(str(self.saved), expected_content="old snapshot"))

    def rejected(self):
        return self.connection.execute(
            "SELECT source, kind, reason, record FROM native_listing_rejected ORDER BY rowid").fetchall()

    def test_bad_records_are_set_aside_and_the_rest_import(self):
        # The shapes that blocked a real file: an enchantment ID saved as the
        # quality, and a new listing reported slightly over 30 days.
        enchanted = self.scan("102").replace('["Trait"] = 3', '["Quality"] = 26580, ["Trait"] = 3')
        self.import_file([self.scan("101"), enchanted, self.scan("103", remaining=2592026),
                          self.scan("104", remaining=2592301), self.scan("105", remaining=-1)],
                         ['{ ["UID"] = "0", ["Time"] = 1000 }'])
        self.assertEqual([(2, 3.72, 744)], self.active())
        self.assertEqual(self.now + 2592000, self.connection.execute(
            "SELECT expires_at FROM native_listing_observations WHERE uid = '103'").fetchone()[0])
        rejected = self.rejected()
        self.assertEqual(["Invalid lifecycle Quality", "Invalid lifecycle TimeRemaining", "Invalid lifecycle TimeRemaining",
                          "Missing/invalid UID or GuildId; install the current ESOTrade addon"], [row[2] for row in rejected])
        self.assertIn('["Quality"] = 26580', rejected[0][3])
        self.assertEqual("purchase", rejected[3][1])
        self.assertIn('["Scans"] = {}', self.saved.read_text(encoding="utf-8"))
        payload = json.loads(self.connection.execute("SELECT payload FROM native_listing_outbox").fetchone()[0])
        self.assertEqual(["101", "103"], [item["uid"] for item in payload["observations"]])

    def test_original_file_is_backed_up_before_it_is_cleared(self):
        content = self.import_file([self.scan()])
        backups = list((Path(self.temp.name) / "scan-backups").iterdir())
        self.assertEqual(1, len(backups))
        self.assertEqual(content, gzip.decompress(backups[0].read_bytes()).decode())
        self.import_file([])  # Nothing to clear, so nothing to copy.
        self.assertEqual(backups, list((Path(self.temp.name) / "scan-backups").iterdir()))

    def test_scans_stay_in_the_file_when_the_backup_fails(self):
        with mock.patch.object(parser, "backup_savedvariables", side_effect=OSError("disk full")):
            content = self.import_file([self.scan()])
        self.assertEqual(content, self.saved.read_text(encoding="utf-8"))
        self.assertEqual([(1, 3.72, 744)], self.active())

    def test_conflicting_records_are_set_aside_without_changing_stored_data(self):
        self.import_file([self.scan()])
        self.import_file([self.scan().replace('["Qty"] = 200', '["Qty"] = 1'),
                          self.scan("102"),
                          self.scan("103"), self.scan("103").replace('["Price"] = 744', '["Price"] = 1'),
                          self.scan("104")],
                         [self.purchase("104").replace('"88"', '"99"')])
        self.assertEqual([(2, 3.72, 744)], self.active())
        self.assertEqual(
            ["Conflicting listing UID attributes"] * 3 + ["Conflicting listing UID guild scope"] * 2,
            sorted(row[2] for row in self.rejected()))

    def deliver(self, answer, status=200):
        def respond(request, **kwargs):
            body = io.BytesIO(json.dumps(answer).encode())
            if status != 200:
                raise urllib.error.HTTPError(request.full_url, status, "Error", {}, body)
            return body
        return lifecycle.deliver_outbox(self.db, "https://example.invalid", "test-token", respond, self.now)

    def test_records_the_server_refuses_are_set_aside_instead_of_blocking_delivery(self):
        self.import_file([self.scan("101"), self.scan("102")])
        self.assertEqual(1, self.deliver({"success": True, "lifecycle_version": 1, "accepted": 1,
                                          "rejected": [{"kind": "observation", "index": 1, "error": "Conflict"}]}))
        self.assertEqual(0, self.outbox_count())
        source, kind, reason, record = self.rejected()[0]
        self.assertEqual(("server", "observation", "Conflict"), (source, kind, reason))
        self.assertEqual("102", json.loads(record)["uid"])
        self.import_file([self.scan("103")])
        self.assertEqual(1, self.deliver({"error": "Conflict", "rejected": [
            {"kind": "observation", "index": 0, "error": "Conflict"}]}, status=400))
        self.assertEqual((0, 2), (self.outbox_count(), len(self.rejected())))

    def test_unclear_refusals_keep_the_batch_for_retry(self):
        for answer, status in (
                ({"success": True, "lifecycle_version": 1, "accepted": 1}, 200),
                ({"success": True, "lifecycle_version": 1, "accepted": 1, "rejected": [{"kind": "observation", "index": 9}]}, 200),
                ({"success": True, "lifecycle_version": 1, "accepted": 0, "rejected": [{"kind": "observation", "index": 0}] * 2}, 200),
                ({"error": "Invalid scanner character metadata."}, 400),
                ({"error": "Conflict", "rejected": [{"kind": "observation", "index": 0}]}, 400)):
            with self.subTest(answer=answer):
                self.connection.execute("DELETE FROM native_listing_outbox")
                self.connection.commit()
                self.import_file([self.scan("101"), self.scan("102")])
                self.assertEqual(0, self.deliver(answer, status))
                self.assertEqual((1, []), (self.outbox_count(), self.rejected()))

    def test_only_expired_purchases_are_dropped_unsent_and_missing_auth_stays_quiet(self):
        self.import_file([self.scan(captured=self.now - 2592001, remaining=None)])
        network = mock.Mock()
        self.assertEqual(0, lifecycle.deliver_outbox(self.db, "https://example.invalid", "", network, self.now))
        network.assert_not_called()
        self.assertEqual(1, self.outbox_count())
        sent = []

        def acknowledge(request, timeout):
            sent.append(json.loads(request.data))
            return io.BytesIO(b'{"success": true, "lifecycle_version": 1, "accepted": 1}')
        # Too old for the marketplace, but it still adds to the server's price history.
        self.assertEqual(1, lifecycle.deliver_outbox(self.db, "https://example.invalid", "test-token", acknowledge, self.now))
        self.assertEqual(self.now - 2592001, sent[0]["observations"][0]["observed_at"])
        self.import_file(purchases=[self.purchase()])
        self.assertEqual(0, lifecycle.deliver_outbox(self.db, "https://example.invalid", "test-token", network, self.now + 2592002))
        network.assert_not_called()
        self.assertEqual(0, self.outbox_count())

    def test_price_history_keeps_expired_unknown_and_repeated_listings_once(self):
        old = self.scan("201", captured=self.now - 2592001, remaining=None)
        ended = self.scan("202", captured=self.now - 100, remaining=10)
        unknown = self.scan("203").replace('["ItemId"] = 123', '["ItemId"] = 999')
        self.import_file([old, ended, unknown, self.scan("204")])
        self.import_file([self.scan("204"), self.scan("205")])
        rows = self.connection.execute(
            "SELECT uid, game_item_id, unit_price, quantity FROM listing_price_history ORDER BY uid").fetchall()
        self.assertEqual([("201", 123, 3.72, 200), ("202", 123, 3.72, 200), ("203", 999, 3.72, 200),
                          ("204", 123, 3.72, 200), ("205", 123, 3.72, 200)], rows)
        self.assertEqual((None, 4), self.connection.execute(
            "SELECT typical_price, sample_count FROM listing_typical_prices WHERE game_item_id = 123").fetchone())
        self.import_file([self.scan("206")])
        self.assertEqual((3.72, 5), self.connection.execute(
            "SELECT typical_price, sample_count FROM listing_typical_prices WHERE game_item_id = 123").fetchone())

    def test_megaservers_keep_same_uid_separate_and_route_purchase_correctly(self):
        na = self.scan().replace('["GuildId"]', '["Server"] = "NA", ["GuildId"]')
        eu = self.scan().replace('["GuildId"]', '["Server"] = "EU", ["GuildId"]')
        self.import_file([na, eu])
        self.assertEqual(2, self.connection.execute("SELECT COUNT(*) FROM native_listing_observations").fetchone()[0])
        self.import_file([], [self.purchase().replace('["GuildId"]', '["Server"] = "EU", ["GuildId"]')])
        self.assertEqual([("NA",)], self.connection.execute("SELECT server FROM guild_trader_active_listings").fetchall())
        payloads = [json.loads(row[0]) for row in self.connection.execute("SELECT payload FROM native_listing_outbox")]
        self.assertEqual("EU", next(payload for payload in payloads if "purchases" in payload)["server"])

    def test_failed_atomic_clear_preserves_source_and_leaves_no_staged_file(self):
        content = 'ESOTradeVars = { ["Scans"] = {' + self.scan() + '}, ["PlayerName"] = "Test Hero" }'
        self.saved.write_text(content, encoding="utf-8")
        with mock.patch.object(parser.os, "replace", side_effect=PermissionError("game is writing")):
            self.assertFalse(parser.reset_esotrade_scans_on_disk(str(self.saved), expected_content=content))
        self.assertEqual(content, self.saved.read_text(encoding="utf-8"))
        self.assertEqual([], list(Path(self.temp.name).glob('.esotrade-clear-*')))

    def unknown_scan(self, uid="201", **kwargs):
        return self.scan(uid, **kwargs).replace('["ItemId"] = 123', '["ItemId"] = 999')

    def pending_count(self):
        return self.connection.execute("SELECT COUNT(*) FROM native_listing_catalog_pending").fetchone()[0]

    def test_catalog_gap_does_not_block_known_scans_or_purchases(self):
        scans = [self.scan(), self.scan("102"), self.unknown_scan()]
        self.import_file(scans, [self.purchase()])
        self.import_file(scans, [self.purchase()])
        self.assertEqual([(1, 3.72, 744)], self.active())
        self.assertEqual(1, self.pending_count())
        self.assertIn('["Scans"] = {}', self.saved.read_text(encoding="utf-8"))
        payloads = [json.loads(row[0]) for row in self.connection.execute("SELECT payload FROM native_listing_outbox")]
        self.assertTrue(any(p.get("purchases") for p in payloads))
        self.assertTrue(all(o["game_item_id"] == 123 for p in payloads for o in p.get("observations", [])))

    def test_catalog_recovery_survives_restart_and_preserves_latest_observation(self):
        self.import_file([self.unknown_scan(captured=self.now - 50, remaining=150)])
        self.import_file([self.unknown_scan(captured=self.now - 100, remaining=500)])
        self.assertEqual(0, self.outbox_count())
        self.assertEqual(0, lifecycle.recover_catalog_records(self.db))
        self.connection.execute("INSERT INTO items VALUES (999)")
        self.connection.commit()
        saved_bytes = self.saved.read_bytes()
        self.assertEqual(1, lifecycle.recover_catalog_records(self.db))
        self.assertEqual(0, lifecycle.recover_catalog_records(self.db))
        self.assertEqual(saved_bytes, self.saved.read_bytes())
        self.assertEqual(0, self.pending_count())
        self.assertEqual((self.now - 50, self.now + 100), self.connection.execute(
            "SELECT observed_at, expires_at FROM native_listing_observations").fetchone())
        payload = json.loads(self.connection.execute("SELECT payload FROM native_listing_outbox").fetchone()[0])
        self.assertEqual(self.now - 50, payload["observations"][0]["observed_at"])
        self.assertIn("player_class", payload)

    def test_recovery_failure_rolls_back_and_leaves_pending_for_retry(self):
        self.import_file([self.unknown_scan()])
        self.connection.execute("INSERT INTO items VALUES (999)")
        self.connection.commit()
        with mock.patch.object(lifecycle, "queue_records", side_effect=sqlite3.OperationalError("disk full")):
            with self.assertRaises(sqlite3.OperationalError):
                lifecycle.recover_catalog_records(self.db)
        self.assertEqual(1, self.pending_count())
        self.assertEqual([], self.active())
        self.assertEqual(0, self.outbox_count())

    def test_pending_commit_failure_preserves_source_and_all_events(self):
        content = 'ESOTradeVars = { ["Scans"] = {' + self.scan() + ',' + self.unknown_scan() + '} }'
        self.saved.write_text(content, encoding="utf-8")
        with mock.patch.object(parser, "commit_local_sync", side_effect=RuntimeError("commit failed")):
            with self.assertRaises(RuntimeError):
                parser.parse_and_sync_esotrade(str(self.saved))
        self.assertEqual(content, self.saved.read_text(encoding="utf-8"))
        self.assertEqual(0, self.pending_count())
        self.assertEqual([], self.active())
        self.assertEqual(0, self.outbox_count())

    def test_unknown_item_link_keeps_native_identity_instead_of_catalog_fallback(self):
        scan = self.scan().replace('["ItemId"] = 123', '["ItemId"] = 123, ["Link"] = "|H1:item:999:0|h|h"')
        self.import_file([scan])
        self.assertEqual([], self.active())
        self.assertEqual((999,), self.connection.execute("SELECT game_item_id FROM native_listing_catalog_pending").fetchone())

    def test_unknown_items_still_validate_attributes_and_guild_scope(self):
        self.import_file([self.unknown_scan()])
        for scan in (self.unknown_scan().replace('["Qty"] = 200', '["Qty"] = 1'),
                     self.unknown_scan().replace('["GuildId"] = "88"', '["GuildId"] = "89"'),
                     self.unknown_scan("202", remaining=-1)):
            self.import_file([self.scan(), scan])
        self.assertEqual(1, self.pending_count())
        self.assertEqual(3, len(self.rejected()))
        self.assertEqual([(1, 3.72, 744)], self.active())

    def test_purchased_expired_and_stale_pending_scans_cannot_reappear(self):
        self.import_file([self.unknown_scan(), self.unknown_scan("202", captured=self.now - 31 * 86400),
                          self.unknown_scan("203", captured=self.now - 100, remaining=10)])
        self.assertEqual(1, self.pending_count())
        self.import_file([], [self.purchase("201")])
        self.import_file([self.unknown_scan()])
        self.assertEqual(0, self.pending_count())
        self.connection.execute("INSERT INTO items VALUES (999)")
        self.connection.commit()
        self.assertEqual(0, lifecycle.recover_catalog_records(self.db))
        self.assertEqual([], self.active())

    def test_pending_is_scoped_by_megaserver(self):
        na = self.unknown_scan().replace('["GuildId"]', '["Server"] = "NA", ["GuildId"]')
        eu = self.unknown_scan().replace('["GuildId"]', '["Server"] = "EU", ["GuildId"]')
        purchase = self.purchase("201").replace('["GuildId"]', '["Server"] = "NA", ["GuildId"]')
        self.import_file([na, eu], [purchase])
        self.assertEqual(1, self.pending_count())
        self.connection.execute("INSERT INTO items VALUES (999)")
        self.connection.commit()
        lifecycle.recover_catalog_records(self.db)
        self.assertEqual([("EU",)], self.connection.execute("SELECT server FROM guild_trader_active_listings").fetchall())

    def test_older_rescan_after_catalog_refresh_does_not_lose_newer_pending_scan(self):
        self.import_file([self.unknown_scan(captured=self.now - 10, remaining=100)])
        self.connection.execute("INSERT INTO items VALUES (999)")
        self.connection.commit()
        self.import_file([self.unknown_scan(captured=self.now - 20, remaining=100)])
        self.assertEqual((self.now - 10, self.now + 90), self.connection.execute(
            "SELECT observed_at, expires_at FROM native_listing_observations").fetchone())
        self.assertEqual(0, self.pending_count())

    def test_disjoint_guild_pages_and_empty_scans_never_reconcile_absence(self):
        guild_b = lambda uid, **kw: (
            self.scan(uid, **kw)
            .replace('["GuildId"] = "88"', '["GuildId"] = "89"')
            .replace('["Guild"] = "Test Guild"', '["Guild"] = "Second Guild"')
        )
        # Guild A ("88") -> Guild B ("89") -> Guild A ("88") disjoint page -> empty scan table.
        self.import_file([self.scan("101"), self.scan("102")])
        self.import_file([guild_b("201", captured=self.now + 10), guild_b("202", captured=self.now + 10)])
        self.import_file([self.scan("103", captured=self.now + 30)])
        self.import_file([])
        self.assertEqual([(2, 3.72, 744), (3, 3.72, 744)], sorted(self.active()))
        by_guild = self.connection.execute(
            "SELECT guild_id, uid FROM native_listing_observations ORDER BY guild_id, uid").fetchall()
        self.assertEqual([("88", "101"), ("88", "102"), ("88", "103"), ("89", "201"), ("89", "202")], by_guild)


if __name__ == "__main__":
    unittest.main()
