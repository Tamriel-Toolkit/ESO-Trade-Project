"""Reading and clearing the game's file, on made-up files in a temporary folder."""
import gzip
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import savedvariables as saved


def scan(uid="101", **changes):
    fields = {"UID": f'"{uid}"', "GuildId": '"88"', "ItemId": 123, "Name": '"Test Item^n"', "Price": 744, "Qty": 200, "Seller": '"@Test"',
              "Guild": '"Test Guild"', "Server": '"NA"', "Time": 1792291946, "Trait": 3, "TimeRemaining": 86400, **changes}
    return "{ " + ", ".join(f'["{key}"] = {value}' for key, value in fields.items() if value is not None) + " }"


def purchase(uid="101", time=1792291946):
    return f'{{ ["UID"] = "{uid}", ["GuildId"] = "88", ["Time"] = {time} }}'


def saved_file(scans=(), purchases=(), name="Ann", extra=""):
    return (f'ESOTradeVars = {{ ["PlayerName"] = "{name}", ["PlayerClass"] = 6, ["PlayerLevel"] = 42, ["PlayerAlliance"] = 3, ["Scans"] = {{' + ", ".join(scans)
            + '}, ["Purchases"] = {' + ", ".join(purchases) + '}, ["Gear"] = { [1] = { ["Slot"] = 0, ["Name"] = "Hat^n", ["Quality"] = 5, '
            '["Link"] = "|H0:item:9:3:4:0:5:0|h|h", ["TraitId"] = 18, ["Icon"] = "/esoui/art/hat.dds" }, [2] = { ["Slot"] = 1 } }, '
            '["TraitResearch"] = { [1] = { ["EquipmentType"] = "Bow", ["TraitId"] = 1, ["Status"] = "researching", ["StartedAt"] = 1000 }, '
            '[2] = { ["EquipmentType"] = "Bow", ["TraitId"] = 2, ["Status"] = "odd" } }' + extra + " }")


ROSTER = """, ["Account"] = "@Ann.Test", ["Megaserver"] = "EU", ["CharacterId"] = "8796093022208000001", ["RosterTime"] = 1792291946,
    ["Roster"] = { [1] = { ["Id"] = "8796093022208000001", ["Name"] = "Ann^Fx", ["Level"] = 42, ["Class"] = 6, ["Alliance"] = 3 },
    [2] = { ["Id"] = "8796093022208000002", ["Name"] = "Bea", ["Level"] = 0, ["Class"] = 99, ["Alliance"] = 3 }, [3] = { ["Id"] = "nil", ["Name"] = "Broken" } }"""


class ReadingTests(unittest.TestCase):
    def test_reads_a_complete_file(self):
        content = saved_file([scan("18446744073709551615"), scan("2", Server='"EU"')], [purchase("3")])
        rejected = []
        observations, purchases = saved.parse_records(content, rejected)
        self.assertEqual([], rejected)
        self.assertEqual([("18446744073709551615", "NA", "Test Item"), ("2", "EU", "Test Item")],
                         [(item["uid"], item["server"], item["item_name"]) for item in observations])
        self.assertEqual("3", purchases[0]["uid"])
        self.assertEqual({"character_name": "Ann", "class": "Templar", "level": 42, "alliance": 3, "master_crafter": 0}, saved.parse_character(content))
        (hat,) = saved.parse_gear(content)
        self.assertEqual(("Hat", 5, "Divines", "https://esoicons.uesp.net/esoui/art/hat.png"),
                         (hat["item_name"], hat["quality"], hat["trait_name"], hat["item_icon"]))
        (bow,) = saved.parse_research(content)
        self.assertEqual(("Woodworking", "RESEARCHING", "1970-01-01 00:16:40"), (bow["crafting_type"], bow["research_status"], bow["started_at"]))

    def test_reads_every_character_on_the_account(self):
        content = saved_file(extra=ROSTER)
        self.assertEqual({"account": "@Ann.Test", "server": "EU", "captured_at": 1792291946, "characters": [
            {"id": "8796093022208000001", "name": "Ann", "class": "Templar", "level": 42, "alliance": 3},
            {"id": "8796093022208000002", "name": "Bea", "class": None, "level": None, "alliance": 3}]}, saved.parse_roster(content))
        self.assertEqual("8796093022208000001", saved.parse_character_id(content))
        self.assertIsNone(saved.parse_roster(saved_file()))
        self.assertIsNone(saved.parse_roster(saved_file(extra=ROSTER.replace('"EU"', '""'))))

    def test_item_id_comes_from_the_link(self):
        (item,), _ = saved.parse_records(saved_file([scan(Link='"|H0:item:777:1:1|h|h"')]), [])
        self.assertEqual(777, item["game_item_id"])

    def test_this_computers_clock_never_rejects_a_scan(self):
        rejected = []
        with mock.patch("time.time", return_value=1000):
            observations, purchases = saved.parse_records(saved_file([scan()], [purchase()]), rejected)
        self.assertEqual((1, 1, []), (len(observations), len(purchases), rejected))

    def test_bad_records_are_set_aside_with_their_text(self):
        for change in ({"Qty": 0}, {"Price": -1}, {"Price": '"broken"'}, {"Price": "12oops"}, {"Price": None}, {"UID": 5},
                       {"GuildId": None}, {"Seller": '""'}, {"TimeRemaining": 99999999}, {"Trait": 61}, {"Server": '"PTS"'}):
            with self.subTest(change=change):
                rejected = []
                observations, _ = saved.parse_records(saved_file([scan("1"), scan("2", **change)]), rejected)
                self.assertEqual(["1"], [item["uid"] for item in observations])
                self.assertEqual(1, len(rejected))
                self.assertIn('["ItemId"] = 123', rejected[0][2])

    def test_incomplete_files_are_refused(self):
        for content in ("", "not a saved file", 'A = { ["Scans"] = { [1] = { ["Price"] = 100 }', 'A = { ["Scans"] = {}', 'A = { ["Name"] = "open }',
                        'A = { ["Scans"] = {} } }', 'A = { ["Scans"] = false, ["Gear"] = {} }', 'A = { ["Name"] = "Braces {inside}" }',
                        'A = { ["Name"] = "Escaped \\"quote\\"" }'):
            with self.subTest(content=content), self.assertRaises(ValueError):
                saved.validate_savedvariables_structure(content)


class ClearingTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="eso-saved-tests-")
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.file = self.folder / "ESOTrade.lua"
        # The game writes CRLF on Windows, which must survive.
        self.data = saved_file([scan()], [purchase()]).replace(", [", ",\r\n[").encode()
        self.file.write_bytes(self.data)

    def test_clears_only_scans_and_purchases(self):
        cleared = saved.clear_scans(str(self.file), self.data)
        self.assertEqual(cleared, self.file.read_bytes())
        content = cleared.decode()
        self.assertEqual(("", ""), (saved.table_text(content, "Scans"), saved.table_text(content, "Purchases")))
        self.assertEqual(saved.table_text(self.data.decode(), "Gear"), saved.table_text(content, "Gear"))
        self.assertIn("\r\n", content)

    def test_leaves_a_file_the_game_has_written_again(self):
        newer = saved_file([scan("5")]).encode()
        self.file.write_bytes(newer)
        self.assertIsNone(saved.clear_scans(str(self.file), self.data))
        self.assertEqual(newer, self.file.read_bytes())

    def test_a_full_disk_leaves_the_file_whole(self):
        with mock.patch("savedvariables.os.fsync", side_effect=OSError("No space left")), self.assertRaises(OSError):
            saved.clear_scans(str(self.file), self.data)
        self.assertEqual(self.data, self.file.read_bytes())
        self.assertEqual([self.file], list(self.folder.iterdir()))

    def test_backup_holds_the_original_bytes(self):
        path = saved.back_up(str(self.folder / "copies"), self.data)
        self.assertEqual(self.data, gzip.decompress(Path(path).read_bytes()))
        self.assertEqual(path, saved.back_up(str(self.folder / "copies"), self.data))


if __name__ == "__main__":
    unittest.main()
