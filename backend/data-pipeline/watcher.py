#!/usr/bin/env python3
"""Send ESOTrade scans, gear and research to the website as the game saves them.

It needs the game's saved file, the website's address and an upload key. It never touches the website's database.
"""
import argparse
import hashlib
import os
import sqlite3
import sys
import time
from savedvariables import (back_up, clear_scans, parse_character, parse_character_id, parse_gear, parse_records, parse_research,
                            parse_roster, table_text, validate_savedvariables_structure)
from sender import Sender, backoff, check_address
from spool import Spool, home

SAVED_FILES = [os.path.expanduser(f"~/{folder}Documents/Elder Scrolls Online/live/SavedVariables/ESOTrade.lua") for folder in ("", "OneDrive/")]
OLD_DATABASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "exports", "eso_catalog.db")
SEND_EVERY = 30


def capture(spool, path, server, account, backups, say=print):
    """Queue everything new in the file, then clear its scans. Returns False if this version was already read."""
    with open(path, "rb") as file:
        data = file.read()
    digest = hashlib.sha256(data).hexdigest()
    known = spool.db.execute("SELECT content_hash FROM sources WHERE path = ?", (path,)).fetchone()
    if known and known[0] == digest:
        return False
    content = data.decode("utf-8")
    validate_savedvariables_structure(content)
    rejected = []
    observations, purchases = parse_records(content, rejected)
    character, gear, research, roster = parse_character(content), parse_gear(content), parse_research(content), parse_roster(content)

    def read(version):
        spool.db.execute("INSERT INTO sources VALUES (?, ?, ?) ON CONFLICT (path) DO UPDATE SET content_hash = excluded.content_hash, captured_at = excluded.captured_at",
                         (path, version, int(time.time())))

    with spool.change():
        for region in ("NA", "EU"):
            spool.add_market(server, account, region, *([item for item in records if item["server"] == region] for records in (observations, purchases)))
        if roster:
            spool.add(server, account, "roster", roster, slot=f"roster {roster['account']} {roster['server']}")
        if character:
            name = character["character_name"]
            number = roster and parse_character_id(content)
            whose = {"account": roster["account"], "server": roster["server"], "character_id": number} if number else {}
            spool.add(server, account, "gear", {**character, **whose, "gear": gear}, slot=f"gear {number or name}")
            if research:
                spool.add(server, account, "traits", {"character_name": name, **whose, "traits": research}, slot=f"traits {number or name}")
        spool.set_aside("file", rejected)
        read(digest)
    source = f" from {character['character_name']}" if character else ""
    say(f"Read {len(observations)} listings and {len(purchases)} purchases{source}."
        + (f" {len(rejected)} unreadable record(s) were set aside." if rejected else ""))
    if any(table_text(content, name).strip() for name in ("Scans", "Purchases")):
        try:
            back_up(backups, data)
            cleared = clear_scans(path, data)
            if cleared is not None:
                with spool.change():
                    read(hashlib.sha256(cleared).hexdigest())
        except (OSError, sqlite3.Error) as error:
            # Everything is queued already. Reading the same scans again does no harm.
            say(f"The scans were queued but not cleared from the game's file ({error}).")
    return True


class Watch:
    """Reads a file once it has stopped changing, and tries again later if that fails."""
    def __init__(self, path, read, say=print):
        self.path, self.read, self.say = path, read, say
        self.seen = self.done = None
        self.failures = self.retry_at = 0

    def check(self, now):
        try:
            info = os.stat(self.path)
        except OSError:
            self.seen = self.done = None
            return
        state = (info.st_mtime_ns, info.st_size)
        if state != self.seen:
            # The game may still be writing. Look again next time.
            self.seen, self.failures, self.retry_at = state, 0, 0
            return
        if state == self.done or now < self.retry_at:
            return
        try:
            self.read(self.path)
            self.done = state
        except (OSError, ValueError, sqlite3.Error) as error:
            wait = backoff(self.failures)
            self.failures, self.retry_at = self.failures + 1, now + wait
            self.say(f"Couldn't read the scans: {error}. The file was left as it is; trying again in {wait} seconds.")


def report(spool, server, say=print):
    account = spool.setting(f"account {server}", {}).get("id")
    waiting = spool.db.execute("SELECT COUNT(*) FROM uploads WHERE server = ? AND account IS ? AND problem IS NULL", (server, account)).fetchone()[0]
    say(f"{waiting} upload(s) waiting to be sent to {server}.")
    for problem, count in spool.db.execute("SELECT problem, COUNT(*) FROM uploads WHERE server = ? AND account IS ? AND problem IS NOT NULL GROUP BY problem", (server, account)):
        say(f"{count} waiting: {problem}.")
    other = spool.db.execute("SELECT COUNT(*) FROM uploads WHERE server IS NOT ? OR account IS NOT ?", (server, account)).fetchone()[0]
    if other:
        say(f"{other} waiting for another account or website. They are sent when you use that account's key again.")
    for reason, count in spool.db.execute("SELECT reason, COUNT(*) FROM rejected GROUP BY reason ORDER BY COUNT(*) DESC LIMIT 10"):
        say(f"{count} set aside: {reason}.")


def main(arguments=None):
    if sys.stdout and hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    options = argparse.ArgumentParser(description="Send ESOTrade scans to the website.")
    options.add_argument("--file", action="append", help="The game's ESOTrade.lua, if it isn't in the usual folder")
    options.add_argument("--server-url", default=os.environ.get("ESOTRADE_SERVER_URL", "http://localhost:5001"), help="The website's address")
    options.add_argument("--once", action="store_true", help="Read and send once, then stop")
    options.add_argument("--status", action="store_true", help="Show what is waiting, then stop")
    chosen = options.parse_args(arguments)
    try:
        server = check_address(chosen.server_url)
        folder = home()
        spool = Spool(os.path.join(folder, "uploads.db"))
    except (OSError, ValueError, RuntimeError, sqlite3.Error) as error:
        print(f"The uploader couldn't start: {error}")
        return 1
    try:
        if chosen.status:
            report(spool, server)
            return 0
        try:
            adopted = spool.adopt(OLD_DATABASE, server)
            if adopted:
                print(f"Took over {adopted} upload(s) left by the older uploader.")
        except (OSError, ValueError, KeyError, sqlite3.Error) as error:
            # New scans matter more. It is tried again at the next start.
            print(f"Couldn't read what the older uploader left ({error}). That file was not changed.")
        key = os.environ.get("ESOTRADE_AUTH_TOKEN")
        if not key:
            print("No upload key is set, so scans are kept on this PC for now. Make a key in Settings on the website and set it as ESOTRADE_AUTH_TOKEN.")
        sender = Sender(spool, server, key)

        def read(path):
            return capture(spool, path, server, sender.known_account(), os.path.join(folder, "scan-backups"))

        files = chosen.file or SAVED_FILES
        if chosen.once:
            found = [path for path in files if os.path.exists(path)]
            if not found:
                print("ESOTrade.lua wasn't found. Use --file to choose it.")
                return 1
            try:
                for path in found:
                    read(path)
            except (OSError, ValueError, sqlite3.Error) as error:
                print(f"Couldn't read the scans: {error}. The file was left as it is.")
                return 1
            while sender.send():
                pass
            report(spool, server)
            return 0
        watches = [Watch(path, read) for path in files]
        print("Waiting for the game to save scans. Press Ctrl+C to stop.")
        send_at = 0
        while True:
            now = time.time()
            for watch in watches:
                watch.check(now)
            if now >= send_at:
                try:
                    send_at = 0 if sender.send() else now + SEND_EVERY
                except sqlite3.Error as error:
                    print(f"The upload queue couldn't be used: {error}. Trying again shortly.")
                    send_at = now + SEND_EVERY
            time.sleep(2)
    except KeyboardInterrupt:
        print("Stopped.")
        return 0
    finally:
        spool.close()


if __name__ == "__main__":
    sys.exit(main())
