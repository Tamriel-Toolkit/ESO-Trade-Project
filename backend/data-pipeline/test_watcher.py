"""The whole uploader against a small local web server. Temporary folders only, and no game files."""
import http.server
import json
import os
import sqlite3
import tempfile
import threading
import time
import unittest
from contextlib import closing
from pathlib import Path
from unittest import mock

import watcher
from sender import Sender, check_address
from spool import Spool
from test_savedvariables import ROSTER, purchase, saved_file, scan

KEY = "upload_" + "a" * 64
OTHER_KEY = "upload_" + "b" * 64


class Website:
    """Answers like the real one. `answer` can replace any reply: it gets (path, body) and returns (status, body, headers) or None."""
    def __init__(self, test):
        self.received, self.answer, self.accounts = [], lambda path, body: None, {KEY: 7, OTHER_KEY: 8}
        site = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def reply(self):
                length = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(length)) if length else None
                account = site.accounts.get((self.headers.get("Authorization") or "").removeprefix("Bearer "))
                status, answer, headers = site.answer(self.path, body) or site.usual(self.path, body, account)
                if status == 200 and body:
                    site.received.append((account, self.path.rsplit("/", 1)[1], body))
                data = answer if isinstance(answer, bytes) else json.dumps(answer).encode()
                self.send_response(status)
                for name, value in {**headers, "Content-Length": str(len(data))}.items():
                    self.send_header(name, value)
                self.end_headers()
                self.wfile.write(data)
            do_GET = do_POST = reply

            def log_message(self, *args):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.address = f"http://127.0.0.1:{self.server.server_address[1]}"
        thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True)
        thread.start()
        test.addCleanup(self.server.server_close)
        test.addCleanup(self.server.shutdown)

    @staticmethod
    def usual(path, body, account):
        if not account:
            return 401, {"error": "Bad key"}, {}
        if body is None:
            return 200, {"success": True, "account": account}, {}
        count = len(body.get("observations", [])) + len(body.get("purchases", []))
        return 200, {"success": True, "lifecycle_version": 1, "accepted": count, "rejected": []}, {}

    def uids(self, name="observations"):
        return [item["uid"] for _, _, body in self.received for item in body.get(name, [])]


class UploaderTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="eso-uploader-tests-")
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.file = self.folder / "ESOTrade.lua"
        self.site = Website(self)
        self.said = []
        self.now = int(time.time())
        self.open_spool()
        self.sender = self.sender_for(KEY)

    def open_spool(self):
        self.spool = Spool(str(self.folder / "app" / "uploads.db"))
        self.addCleanup(self.spool.close)

    def sender_for(self, key, address=None):
        return Sender(self.spool, address or self.site.address, key, say=self.said.append)

    def capture(self, scans=(), purchases=(), sender=None, **options):
        self.file.write_text(saved_file(scans, purchases, **options), encoding="utf-8")
        sender = sender or self.sender
        return watcher.capture(self.spool, str(self.file), sender.server, sender.known_account(), str(self.folder / "copies"), say=self.said.append)

    def waiting(self):
        return self.spool.db.execute("SELECT COUNT(*) FROM uploads").fetchone()[0]

    def problems(self):
        return [row[0] for row in self.spool.db.execute("SELECT problem FROM uploads WHERE problem IS NOT NULL")]

    def set_aside(self):
        return [(row[0], json.loads(row[1]).get("uid")) for row in self.spool.db.execute("SELECT source, record FROM rejected WHERE source = 'server'")]

    def send_all(self, later=0):
        while self.sender.send(now=self.now + later):
            pass

    def test_scans_gear_and_research_arrive_and_only_then_leave_the_queue(self):
        before = self.now - 20 * 86400
        self.assertTrue(self.capture([scan("18446744073709551615", Time=before), scan("2", Server='"EU"')], [purchase("3", before)]))
        self.assertNotIn("18446744073709551615", self.file.read_text())
        self.assertEqual(1, len(list((self.folder / "copies").iterdir())))
        self.assertEqual(5, self.waiting())
        self.send_all()
        self.assertEqual(0, self.waiting())
        self.assertEqual(["18446744073709551615", "2"], self.site.uids())
        self.assertEqual([before], [body["observations"][0]["observed_at"] for _, _, body in self.site.received if body.get("server") == "NA" and "observations" in body])
        self.assertEqual(["3"], self.site.uids("purchases"))
        (gear,) = [body for _, path, body in self.site.received if path == "upload-gear"]
        self.assertEqual(("Ann", "Templar", 42, "Hat"), (gear["character_name"], gear["class"], gear["level"], gear["gear"][0]["item_name"]))
        self.assertEqual(1, len([1 for _, path, _ in self.site.received if path == "upload-traits"]))
        # Its own clearing of the file is not news.
        self.assertFalse(watcher.capture(self.spool, str(self.file), self.site.address, 7, str(self.folder / "copies")))

    def test_a_day_offline_and_a_restart_lose_nothing(self):
        self.capture([scan("1")])
        self.sender.opener = mock.Mock(side_effect=OSError("offline"))
        for hour in range(24):
            self.assertEqual(0, self.sender.send(now=self.now + hour * 3600))
        self.assertIn("Couldn't send", self.said[-1])
        self.assertLess(len([line for line in self.said if "Couldn't send" in line]), 15)
        self.spool.close()
        self.open_spool()
        self.sender = self.sender_for(KEY)
        self.send_all(2 * 86400)
        self.assertEqual((["1"], 0), (self.site.uids(), self.waiting()))

    def test_a_lost_answer_is_sent_again_unchanged(self):
        self.capture([scan("1")])
        seen = []
        self.site.answer = lambda path, body: seen.append(body) or (200, b"<html>Sign in to this wifi</html>", {}) if body and "observations" in body else None
        self.sender.send(now=self.now)
        self.assertEqual(3, self.waiting())
        self.site.answer = lambda path, body: seen.append(body) if body and "observations" in body else None
        self.send_all(3600)
        self.assertEqual(seen[0], seen[1])
        self.assertEqual(0, self.waiting())

    def test_a_busy_website_sets_the_pace(self):
        self.capture([scan("1")])
        for status in (429, 503):
            self.spool.db.execute("DELETE FROM settings")
            self.site.answer = lambda path, body: (status, {"error": "busy"}, {"Retry-After": "900"})
            self.sender.account = None
            calls = []
            self.sender.send(now=self.now)
            self.site.answer = lambda path, body: calls.append(path)
            self.sender.send(now=self.now + 890)
            self.assertEqual([], calls)
        self.send_all(1200)
        self.assertEqual(["1"], self.site.uids())

    def test_a_refused_key_is_not_tried_again_but_a_new_one_is(self):
        self.capture([scan("1")])
        calls = []
        self.site.answer = lambda path, body: calls.append(path)
        bad = self.sender_for("upload_" + "c" * 64)
        for _ in range(3):
            self.assertEqual(0, bad.send(now=self.now))
        self.assertEqual(1, len(calls))
        self.assertIn("refused the upload key", self.said[-1])
        self.send_all()
        self.assertEqual(["1"], self.site.uids())

    def test_scans_for_one_account_or_website_never_go_to_another(self):
        self.sender.send(now=self.now)
        self.capture([scan("1")], name="Ann")
        other = self.sender_for(OTHER_KEY)
        # Not confirmed yet whose key this is, so these wait for it instead of joining the first account's.
        self.capture([scan("2")], sender=other, name="Bea")
        while other.send(now=self.now):
            pass
        self.assertEqual({8}, {account for account, _, _ in self.site.received})
        self.assertEqual(["2"], self.site.uids())
        watcher.report(self.spool, self.site.address, say=self.said.append)
        self.assertTrue(any("another account or website" in line for line in self.said))
        second = Website(self)
        elsewhere = self.sender_for(KEY, second.address)
        elsewhere.send(now=self.now)
        self.assertEqual([], second.received)
        self.send_all()
        self.assertEqual([7, 7, 7], [account for account, _, _ in self.site.received if account == 7])
        self.assertEqual(0, self.waiting())

    def test_gear_waits_until_the_eso_account_is_confirmed_on_the_website(self):
        confirmed = []

        def answer(path, body):
            if (body or {}).get("character_id") and not confirmed:
                return 409, {"error": "Not yet", "code": "ACCOUNT_NOT_CONNECTED"}, {}
        self.site.answer = answer
        self.capture([scan("1")], extra=ROSTER)
        self.send_all()
        self.assertEqual(["upload-scans", "upload-roster"], [path for _, path, _ in self.site.received])
        self.assertEqual(2, len(self.problems()))
        self.assertIn("add this ESO account", self.problems()[0])
        confirmed.append(True)
        self.send_all(301)
        self.assertEqual(0, self.waiting())
        gear = [body for _, path, body in self.site.received if path == "upload-gear"]
        self.assertEqual([("@Ann.Test", "EU", "8796093022208000001")], [(body["account"], body["server"], body["character_id"]) for body in gear])

    def test_only_the_latest_gear_waits(self):
        self.capture()
        self.capture([scan("1")], extra=', ["IsMasterCrafter"] = 1')
        gear = [json.loads(row[0]) for row in self.spool.db.execute("SELECT payload FROM uploads WHERE kind = 'gear'")]
        self.assertEqual([1], [item["master_crafter"] for item in gear])

    def test_items_the_website_does_not_know_wait_without_holding_back_the_rest(self):
        known = {123}

        def answer(path, body):
            ids = {item["game_item_id"] for item in (body or {}).get("observations", [])}
            return (409, {"code": "UNKNOWN_CATALOG_ITEM", "game_item_ids": sorted(ids - known)}, {}) if ids - known else None
        self.site.answer = answer
        self.capture([scan("1"), scan("2", ItemId=999), scan("3")])
        self.send_all()
        self.assertEqual(["1", "3"], self.site.uids())
        self.assertEqual(1, self.waiting())
        self.assertRegex(self.problems()[0], "item list")
        known.add(999)
        self.send_all(2 * 3600)
        self.assertEqual((["1", "3", "2"], 0), (self.site.uids(), self.waiting()))

    def test_named_refusals_are_kept_and_the_rest_is_done(self):
        def answer(path, body):
            if body and "observations" in body:
                return 200, {"success": True, "accepted": 1, "rejected": [{"kind": "observation", "index": 0, "error": "Conflict"}]}, {}
        self.site.answer = answer
        self.capture([scan("1"), scan("2")])
        self.send_all()
        self.assertEqual(([("server", "1")], 0), (self.set_aside(), self.waiting()))

    def test_an_answer_that_does_not_add_up_keeps_the_scans(self):
        for answer in ({"success": True, "accepted": 1}, {"success": True, "accepted": 1, "rejected": [{"kind": "observation", "index": 9}]}, {"accepted": 2}):
            with self.subTest(answer=answer):
                self.spool.db.execute("DELETE FROM uploads")
                self.capture([scan("1"), scan("2"), ], extra=f', ["Note"] = "{len(str(answer))}"')
                self.site.answer = lambda path, body: (200, answer, {}) if body and "observations" in body else None
                self.sender.send(now=self.now)
                self.assertEqual((1, []), (self.waiting(), self.set_aside()))

    def test_one_poisonous_record_ends_up_alone(self):
        def answer(path, body):
            if any(item["uid"] == "6" for item in (body or {}).get("observations", [])):
                return 400, {"error": "Something in here is wrong", "code": "INVALID_SOURCE_RECORD"}, {}
        self.site.answer = answer
        self.capture([scan(str(number)) for number in range(1, 10)])
        self.send_all()
        self.assertEqual(["1", "2", "3", "4", "5", "7", "8", "9"], sorted(self.site.uids()))
        self.assertEqual(0, self.waiting())
        self.assertEqual(1, len(self.spool.db.execute("SELECT * FROM rejected").fetchall()))

    def test_batches_the_website_finds_too_large_are_split(self):
        self.site.answer = lambda path, body: (413, b"too large", {}) if len((body or {}).get("observations", [])) > 2 else None
        self.capture([scan(str(number)) for number in range(1, 8)])
        self.send_all()
        self.assertEqual(7, len(set(self.site.uids())))
        self.assertEqual(0, self.waiting())

    def test_one_failing_upload_does_not_stop_the_others(self):
        def answer(path, body):
            if path.endswith("upload-gear"):
                return 403, {"error": "Character belongs to another user."}, {}
            if (body or {}).get("server") == "EU":
                return 500, {"error": "Broken"}, {}
        self.site.answer = answer
        self.capture([scan("1"), scan("2", Server='"EU"')])
        self.send_all()
        self.assertEqual(["1"], self.site.uids())
        self.assertEqual(2, len(self.problems()))
        self.site.answer = lambda path, body: None
        self.send_all(86400)
        self.assertEqual(0, self.waiting())

    def test_an_outdated_uploader_keeps_everything(self):
        self.site.answer = lambda path, body: (400, {"error": "Upgrade", "code": "UNSUPPORTED_SCAN_PROTOCOL"}, {}) if body else None
        self.capture([scan("1"), scan("2")])
        self.send_all()
        self.assertEqual(1, self.spool.db.execute("SELECT COUNT(*) FROM uploads WHERE kind = 'market'").fetchone()[0])
        self.assertIn("newer uploader", self.problems()[0])

    def test_the_key_never_follows_a_redirect_or_plain_http(self):
        stranger = Website(self)
        seen = []
        stranger.answer = lambda path, body: seen.append(path)
        self.site.answer = lambda path, body: (302, {"error": "moved"}, {"Location": stranger.address + path})
        self.capture([scan("1")])
        self.sender.send(now=self.now)
        self.assertEqual([], seen)
        for address in ("http://example.test", "ftp://localhost", "example.test", "http://localhost.example.test"):
            with self.subTest(address=address), self.assertRaises(ValueError):
                check_address(address)
        self.assertEqual("https://example.test", check_address("https://example.test/"))

    def test_a_changed_clock_does_not_strand_scans(self):
        self.capture([scan("1")])
        self.site.answer = lambda path, body: (500, {"error": "Broken"}, {}) if body else None
        self.sender.send(now=self.now + 400 * 86400)
        self.spool.remember(f"pause {self.site.address}", {"until": self.now + 400 * 86400, "failures": 3})
        self.site.answer = lambda path, body: None
        self.send_all()
        self.assertEqual(["1"], self.site.uids())

    def test_a_second_uploader_does_not_send_the_same_thing(self):
        self.capture([scan("1")])
        self.sender.account = 7
        self.spool.db.execute("UPDATE uploads SET account = 7")
        taken = [self.sender.take(self.now)["id"] for _ in range(3)]
        self.assertEqual(3, len(set(taken)))
        self.assertIsNone(self.sender.take(self.now))
        self.assertIsNotNone(self.sender.take(self.now + 121))

    def test_a_queue_that_cannot_be_written_leaves_the_file_alone(self):
        original = saved_file([scan("1")])
        self.file.write_text(original, encoding="utf-8")
        for broken in ("add_market", "set_aside"):
            with mock.patch.object(Spool, broken, side_effect=sqlite3.OperationalError("database or disk is full")), self.assertRaises(sqlite3.Error):
                watcher.capture(self.spool, str(self.file), self.site.address, None, str(self.folder / "copies"))
            self.assertEqual((original, 0), (self.file.read_text(encoding="utf-8"), self.waiting()))
        self.assertTrue(watcher.capture(self.spool, str(self.file), self.site.address, None, str(self.folder / "copies"), say=self.said.append))

    def test_scans_stay_in_the_file_when_the_copy_fails(self):
        with mock.patch.object(watcher, "back_up", side_effect=OSError("No space left")):
            self.capture([scan("1")])
        self.assertIn('"1"', self.file.read_text())
        self.assertEqual(3, self.waiting())

    def test_a_file_is_read_once_it_stops_changing_and_again_after_a_failure(self):
        reads = []

        def read(path):
            reads.append(path)
            if len(reads) < 3:
                raise ValueError("Incomplete")
        watch = watcher.Watch(str(self.file), read, say=self.said.append)
        watch.check(0)
        self.file.write_text("half")
        watch.check(2)
        self.file.write_text("half and more")
        watch.check(4)
        self.assertEqual(0, len(reads))
        watch.check(6)
        watch.check(8)
        self.assertEqual(1, len(reads))
        watch.check(100)
        self.assertEqual(2, len(reads))
        watch.check(110)
        self.assertEqual(2, len(reads))
        watch.check(1000)
        watch.check(9000)
        self.assertEqual(3, len(reads))
        self.assertIn("left as it is", self.said[0])

    def test_takes_over_what_the_older_uploader_left(self):
        old = self.folder / "old site" / "eso_catalog.db"
        old.parent.mkdir()
        item = {"uid": "1", "guild_id": "88", "game_item_id": 123, "server": "NA", "observed_at": 5}
        with closing(sqlite3.connect(old)) as db, db:
            db.executescript("""CREATE TABLE native_listing_outbox (payload_hash TEXT, payload TEXT);
                CREATE TABLE native_listing_catalog_pending (server TEXT, payload TEXT);
                CREATE TABLE native_listing_rejected (record_hash TEXT, source TEXT, kind TEXT, reason TEXT, record TEXT, rejected_at INTEGER);
                INSERT INTO native_listing_rejected VALUES ('h', 'file', 'observation', 'Bad', 'text', 1);""")
            db.execute("INSERT INTO native_listing_outbox VALUES ('x', ?)", (json.dumps({"lifecycle_version": 1, "server": "NA", "player_name": "Ann", "observations": [item]}),))
            db.execute("INSERT INTO native_listing_catalog_pending VALUES ('NA', ?)", (json.dumps({**item, "uid": "2"}),))
        before = old.read_bytes()
        self.assertEqual(2, self.spool.adopt(str(old), self.site.address))
        self.assertEqual(0, self.spool.adopt(str(old), self.site.address))
        self.assertEqual(before, old.read_bytes())
        self.send_all()
        self.assertEqual(["1", "2"], self.site.uids())
        self.assertNotIn("player_name", self.site.received[0][2])
        self.assertEqual(1, self.spool.db.execute("SELECT COUNT(*) FROM rejected").fetchone()[0])

    def test_a_queue_from_a_newer_uploader_is_left_alone(self):
        self.spool.db.execute("PRAGMA user_version = 99")
        with self.assertRaisesRegex(RuntimeError, "newer uploader"):
            Spool(str(self.folder / "app" / "uploads.db"))

    def test_runs_once_from_an_empty_folder(self):
        self.file.write_text(saved_file([scan("1")]), encoding="utf-8")
        with mock.patch.dict(os.environ, {"ESOTRADE_HOME": str(self.folder / "fresh"), "ESOTRADE_AUTH_TOKEN": KEY}), \
                mock.patch.object(watcher, "OLD_DATABASE", str(self.folder / "none.db")), mock.patch("builtins.print"):
            self.assertEqual(0, watcher.main(["--once", "--file", str(self.file), "--server-url", self.site.address]))
            self.assertEqual(1, watcher.main(["--once", "--file", str(self.folder / "missing.lua"), "--server-url", self.site.address]))
            self.assertEqual(1, watcher.main(["--once", "--server-url", "http://example.test"]))
        self.assertEqual(["1"], self.site.uids())

    def test_an_unreadable_older_database_does_not_stop_new_scans(self):
        self.file.write_text(saved_file([scan("1")]), encoding="utf-8")
        old = self.folder / "old.db"
        old.write_bytes(b"not a database, but left exactly as it is")
        with mock.patch.dict(os.environ, {"ESOTRADE_HOME": str(self.folder / "fresh"), "ESOTRADE_AUTH_TOKEN": KEY}), \
                mock.patch.object(watcher, "OLD_DATABASE", str(old)), mock.patch("builtins.print") as said:
            self.assertEqual(0, watcher.main(["--once", "--file", str(self.file), "--server-url", self.site.address]))
        self.assertTrue(any("older uploader left" in call.args[0] for call in said.call_args_list))
        self.assertEqual(["1"], self.site.uids())
        self.assertEqual(b"not a database, but left exactly as it is", old.read_bytes())


if __name__ == "__main__":
    unittest.main()
