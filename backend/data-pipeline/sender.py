"""Send queued uploads to the website. Nothing leaves the queue until the website confirms it."""
import hashlib
import json
import random
import time
import urllib.error
import urllib.parse
import urllib.request
from email.utils import parsedate_to_datetime
from spool import KINDS

PATHS = {"market": "/api/market/upload-scans", "roster": "/api/characters/upload-roster", "gear": "/api/characters/upload-gear", "traits": "/api/characters/upload-traits"}
LONGEST_WAIT = 6 * 3600
LEASE = 120


class KeepMethod(urllib.request.HTTPRedirectHandler):
    """Following a redirect could hand the upload key to another website."""
    def redirect_request(self, *args):
        return None


class SiteDown(Exception):
    """The website can't take anything now, so every upload waits."""
    def __init__(self, reason, wait=0):
        super().__init__(reason)
        self.wait = wait


def check_address(server):
    address = urllib.parse.urlsplit(server)
    local = address.hostname in ("localhost", "127.0.0.1", "::1")
    if not address.hostname or address.scheme not in ("http", "https") or (address.scheme == "http" and not local):
        raise ValueError("The website address must start with https:// so the upload key stays private.")
    return f"{address.scheme}://{address.netloc}"


def backoff(attempts, first=30):
    """Longer after each failure, and uneven so many uploaders don't all return at once."""
    return int(min(LONGEST_WAIT, first * 2 ** min(attempts, 10)) * random.uniform(0.8, 1.2))


def asked_to_wait(error, now):
    value = (error.headers.get("Retry-After") if error.headers else None) or ""
    if value.isdigit():
        return min(int(value), 86400)
    try:
        return max(0, min(int(parsedate_to_datetime(value).timestamp()) - now, 86400))
    except (TypeError, ValueError, OverflowError):
        return 0


class Sender:
    def __init__(self, spool, server, key, opener=None, say=print):
        self.spool, self.server, self.key, self.say = spool, check_address(server), key, say
        self.opener = opener or urllib.request.build_opener(KeepMethod).open
        self.key_hash = hashlib.sha256((key or "").encode()).hexdigest()
        self.account = None

    def known_account(self):
        """The account this key belongs to, if the website has said so before."""
        known = self.spool.setting(f"account {self.server}", {})
        return known.get("id") if known.get("key") == self.key_hash else None

    def call(self, path, body=None):
        """Returns (status, answer). Raises SiteDown when there is no usable answer."""
        request = urllib.request.Request(self.server + path, data=body.encode() if body else None,
                                         headers={"Content-Type": "application/json", "Authorization": "Bearer " + self.key})
        try:
            with self.opener(request, timeout=30) as response:
                status, text = response.status, response.read(4 * 1024 * 1024)
        except urllib.error.HTTPError as error:
            with error:
                if error.code == 429 or error.code in (502, 503, 504):
                    raise SiteDown(f"HTTP {error.code}", asked_to_wait(error, int(time.time()))) from None
                try:
                    status, text = error.code, error.read(4 * 1024 * 1024)
                except OSError:
                    raise SiteDown("The connection was lost") from None
        except (OSError, ValueError) as error:
            raise SiteDown(f"No connection ({type(error).__name__})") from None
        try:
            answer = json.loads(text)
        except ValueError:
            answer = None
        if not isinstance(answer, dict):
            if status == 413:
                return status, {}
            raise SiteDown(f"Unexpected answer (HTTP {status})")
        return status, answer

    def send(self, limit=8, now=None):
        """Send what is due. Returns how many uploads were confirmed or split up, so 0 means nothing more to do now."""
        now = int(time.time()) if now is None else now
        spool, server = self.spool, self.server
        if not self.key or spool.setting(f"refused {server}") == self.key_hash:
            return 0
        pause = spool.setting(f"pause {server}", {"until": 0, "failures": 0})
        # A wait longer than we ever ask for means this PC's clock was changed.
        if now < pause["until"] <= now + 86400 + LEASE:
            return 0
        sent = 0
        try:
            if self.account is None:
                status, answer = self.call("/api/upload-keys/current")
                if status != 200 or type(answer.get("account")) is not int:
                    return self.refused(status, sent)
                self.account = answer["account"]
                with spool.change():
                    spool.remember(f"account {server}", {"key": self.key_hash, "id": self.account})
                    # Waiting since before the first sign-in, so it belongs to whoever signs in first.
                    spool.db.execute("UPDATE OR IGNORE uploads SET account = ? WHERE server = ? AND account IS NULL", (self.account, server))
                    spool.db.execute("DELETE FROM uploads WHERE server = ? AND account IS NULL", (server,))
            for _ in range(limit):
                row = self.take(now)
                if not row:
                    break
                status, answer = self.call(PATHS[row["kind"]], row["payload"])
                if status == 401:
                    return self.refused(status, sent)
                with spool.change():
                    sent += self.settle(row, status, answer, now)
            if pause["failures"]:
                spool.remember(f"pause {server}", {"until": 0, "failures": 0})
        except SiteDown as error:
            wait = max(error.wait + random.randint(0, 10), backoff(pause["failures"]))
            spool.remember(f"pause {server}", {"until": now + wait, "failures": pause["failures"] + 1})
            self.say(f"Couldn't send to the website: {error}. Scans are kept; trying again in {wait} seconds.")
        return sent

    def refused(self, status, sent):
        if status != 401:
            raise SiteDown(f"Unexpected answer (HTTP {status})")
        self.spool.remember(f"refused {self.server}", self.key_hash)
        self.say("The website refused the upload key. Make a new one in Settings on the website, then restart the uploader with it. Scans are kept.")
        return sent

    def take(self, now):
        """Claim one upload for two minutes, so a second uploader doesn't send it too and no lock is held while sending."""
        row = self.spool.db.execute("""UPDATE uploads SET next_attempt = ? WHERE id = (
                SELECT id FROM uploads WHERE server = ? AND account = ? AND (next_attempt <= ? OR next_attempt > ?)
                ORDER BY attempts, id LIMIT 1) RETURNING id, kind, slot, payload, attempts, problem""",
            (now + LEASE, self.server, self.account, now, now + 2 * 86400)).fetchone()
        return dict(zip(("id", "kind", "slot", "payload", "attempts", "problem"), row)) if row else None

    def settle(self, row, status, answer, now):
        """Store what the website said about one upload. Returns 1 if that moved it along, or 0 if it has to wait."""
        sent = json.loads(row["payload"])
        code = answer.get("code")
        refused = named_records(answer, sent) if row["kind"] == "market" else []
        if status == 200 and answer.get("success") is True and refused is not None:
            return self.finish(row, refused)
        if status == 400 and refused:
            return self.finish(row, refused)
        if status == 409 and code == "UNKNOWN_CATALOG_ITEM" and self.split_unknown(row, sent, answer, now):
            return 1
        if (status == 413 or (status == 400 and code != "UNSUPPORTED_SCAN_PROTOCOL")):
            if row["kind"] == "market" and self.halve(row, sent):
                return 1
            return self.finish(row, [(row["kind"], str(answer.get("error") or "Too large"), row["payload"])])
        problem = {
            403: "This character belongs to another account on the website",
            409: "The website's item list doesn't have these items yet",
            400: "The website needs a newer uploader",
        }.get(status, f"The website had a problem (HTTP {status})")
        # Only a person can fix these, so there is no point in asking often.
        wait = backoff(row["attempts"], 30 if status >= 500 or status == 200 else 3600)
        if code == "ACCOUNT_NOT_CONNECTED":
            # Usually fixed moments later, with one click on the website.
            problem, wait = "Open Characters on the website and add this ESO account", 300
        self.spool.db.execute("UPDATE uploads SET attempts = attempts + 1, next_attempt = ?, problem = ? WHERE id = ?", (now + wait, problem, row["id"]))
        if problem != row["problem"]:
            self.say(f"An upload is waiting: {problem}.")
        return 0

    def finish(self, row, refused):
        if refused:
            self.spool.set_aside("server", refused)
            self.say(f"The website refused {len(refused)} record(s). They are kept in the queue file.")
        self.spool.db.execute("DELETE FROM uploads WHERE id = ?", (row["id"],))
        return 1

    def replace(self, row, *parts, **options):
        self.spool.db.execute("DELETE FROM uploads WHERE id = ?", (row["id"],))
        for part in parts:
            self.spool.add(self.server, self.account, "market", part, **options)

    def halve(self, row, sent):
        """One bad record must not hold back the rest, so smaller and smaller pieces are tried until it is alone."""
        records = [(name, item) for name, _ in KINDS for item in sent.get(name, [])]
        if len(records) < 2:
            return False
        middle = len(records) // 2
        self.replace(row, *({"lifecycle_version": 1, "server": sent["server"], **grouped(half)} for half in (records[:middle], records[middle:])))
        return True

    def split_unknown(self, row, sent, answer, now):
        """Let known items through. Ones the website doesn't know yet wait for its next item update."""
        unknown = set(answer.get("game_item_ids") or [])
        records = [(name, item) for name, _ in KINDS for item in sent.get(name, [])]
        waiting = [entry for entry in records if entry[1].get("game_item_id") in unknown]
        if not waiting or len(waiting) == len(records):
            return False
        base = {"lifecycle_version": 1, "server": sent["server"]}
        self.replace(row, {**base, **grouped([entry for entry in records if entry not in waiting])})
        self.spool.add(self.server, self.account, "market", {**base, **grouped(waiting)}, next_attempt=now + backoff(0, 3600),
                       problem="The website's item list doesn't have these items yet")
        return True


def grouped(records):
    groups = {}
    for name, item in records:
        groups.setdefault(name, []).append(item)
    return groups


def named_records(answer, sent):
    """The records the website refused by name, or None when its answer doesn't account for everything sent."""
    records = {kind: sent.get(name, []) for name, kind in KINDS}
    refused = answer.get("rejected") or []
    if not isinstance(refused, list) or not all(isinstance(entry, dict) for entry in refused):
        return None
    places = {(entry.get("kind"), entry.get("index")) for entry in refused}
    known = all(kind in records and type(index) is int and 0 <= index < len(records[kind]) for kind, index in places)
    accepted = answer.get("accepted", 0)
    if not known or len(places) != len(refused) or type(accepted) is not int or accepted + len(refused) != sum(map(len, records.values())):
        return None
    return [(entry["kind"], str(entry.get("error", "Refused")), json.dumps({**records[entry["kind"]][entry["index"]], "server": sent["server"]}, sort_keys=True))
            for entry in refused]
