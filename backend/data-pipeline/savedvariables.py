"""Read the file ESO writes for the ESOTrade addon, and clear scans that are safely queued."""
import gzip
import hashlib
import os
import re
import tempfile
import time

RETENTION_SECONDS = 30 * 24 * 60 * 60
# ESO can report a new 30-day listing as a few seconds longer than 30 days.
TIME_REMAINING_DRIFT_SECONDS = 300
# Scan times come from the game. This PC's clock may be wrong, so only the website judges them.
LATEST_TIME = 4102444800

CLASSES = {1: "Dragonknight", 2: "Sorcerer", 3: "Nightblade", 4: "Warden", 5: "Necromancer", 6: "Templar", 117: "Arcanist"}

CRAFTS = {
    "Blacksmithing": ("Axe", "Mace", "Sword", "Battleaxe", "Greatsword", "Maul", "Dagger", "Cuirass", "Sabatons", "Gauntlets", "Helm", "Greaves", "Pauldrons", "Girdle"),
    "Clothier": ("Robe", "Shoes", "Gloves", "Hat", "Breeches", "Epaulets", "Sash", "Jack", "Boots", "Bracers", "Helmet", "Guards", "Arm Cops", "Belt"),
    "Woodworking": ("Bow", "Inferno Staff", "Ice Staff", "Lightning Staff", "Restoration Staff", "Shield"),
}

ESO_TRAIT_NAMES = {
    0: "None",
    # Weapon Traits (1-10, 25)
    1: "Powered",
    2: "Charged",
    3: "Precise",
    4: "Infused",
    5: "Defending",
    6: "Training",
    7: "Sharpened",
    8: "Decisive",
    9: "Intricate",
    10: "Ornate",
    # Armor Traits (11-20, 26)
    11: "Sturdy",
    12: "Impenetrable",
    13: "Reinforced",
    14: "Well-Fitted",
    15: "Training",
    16: "Infused",
    17: "Invigorating",
    18: "Divines",
    19: "Ornate",
    20: "Intricate",
    # Jewelry Traits (21-24, 27-33)
    21: "Healthy",
    22: "Arcane",
    23: "Robust",
    24: "Ornate",
    25: "Nirnhoned",  # Weapon Nirnhoned
    26: "Nirnhoned",  # Armor Nirnhoned
    27: "Intricate",  # Jewelry Intricate
    28: "Swift",      # Jewelry Swift
    29: "Harmony",    # Jewelry Harmony
    30: "Triune",     # Jewelry Triune
    31: "Bloodthirsty", # Jewelry Bloodthirsty
    32: "Protective", # Jewelry Protective
    33: "Infused",    # Jewelry Infused
    # Companion Weapon Traits (34-42)
    34: "Quickened", 35: "Prolific", 36: "Focused", 37: "Shattering", 38: "Aggressive",
    39: "Soothing", 40: "Augmented", 41: "Bolstered", 42: "Vigorous",
    # Companion Armor Traits (43-51)
    43: "Quickened", 44: "Prolific", 45: "Focused", 46: "Shattering", 47: "Aggressive",
    48: "Soothing", 49: "Augmented", 50: "Bolstered", 51: "Vigorous",
    # Companion Jewelry Traits (52-60)
    52: "Quickened", 53: "Prolific", 54: "Focused", 55: "Shattering", 56: "Aggressive",
    57: "Soothing", 58: "Augmented", 59: "Bolstered", 60: "Vigorous",
}

DEFAULT_TRAIT_DESCRIPTIONS = {
    # Weapon Traits
    1: "Increases healing done by up to 9%.",
    2: "Increases chance to apply status effects by up to 480%.",
    3: "Increases Weapon and Spell Critical by up to 7.7%.",
    4: "Increases weapon enchantment effect by up to 30% and reduces enchantment cooldown by up to 50%.",
    5: "Increases total Armor by up to 3276.",
    6: "Increases experience gained from kills by up to 9%.",
    7: "Increases Armor Penetration by up to 3276.",
    8: "Chance to gain 1 additional Ultimate when gaining Ultimate by up to 60%.",
    9: "Increases Inspiration gained from deconstruction by up to 300%.",
    10: "Increases sell price to merchants by 280%.",
    # Armor Traits
    11: "Reduces Block cost by up to 4%.",
    12: "Increases Critical Resistance by up to 127.",
    13: "Increases this item's Armor value by up to 16%.",
    14: "Reduces Sprint, Roll Dodge, and Sneak cost by up to 5%.",
    15: "Increases experience gained from kills by up to 11%.",
    16: "Increases Armor Enchantment effect by up to 20%.",
    17: "Increases Health, Magicka, and Stamina Recovery by up to 16.",
    18: "Increases Mundus Stone effects by up to 9.1%.",
    19: "Increases sell price to merchants by 280%.",
    20: "Increases Inspiration gained from deconstruction by up to 300%.",
    # Jewelry & Nirnhoned
    21: "Increases Maximum Health by up to 957.",
    22: "Increases Maximum Magicka by up to 870.",
    23: "Increases Maximum Stamina by up to 870.",
    24: "Increases sell price to merchants by 280%.",
    25: "Increases Weapon and Spell Damage by up to 15%.",
    26: "Increases Spell and Physical Resistance by up to 301.",
    27: "Increases Inspiration gained from deconstruction by up to 300%.",
    28: "Increases your Movement Speed by up to 7%.",
    29: "Increases the damage, healing, resource restore, and damage shield strength of synergies you activate by up to 880.",
    30: "Increases Maximum Health by up to 478, Maximum Magicka by up to 435, and Maximum Stamina by up to 435.",
    31: "Increases your Damage done against enemies under 25% Health by up to 350.",
    32: "Increases Spell and Physical Resistance by up to 1190.",
    33: "Increases Jewelry Enchantment effectiveness by up to 60%.",
    # Companion Traits
    34: "Reduces ability cooldowns by up to 2.6%.",
    35: "Increases Ultimate generation by up to 9%.",
    36: "Increases Critical Strike Rating by up to 657.",
    37: "Increases Penetration by up to 900.",
    38: "Increases damage done by up to 1.2%.",
    39: "Increases healing done by up to 2.6%.",
    40: "Increases duration of buffs and debuffs by up to 4.4%.",
    41: "Reduces damage taken by up to 2.9%.",
    42: "Increases Max Health by up to 3.6%.",
    43: "Reduces ability cooldowns by up to 2.6%.",
    44: "Increases Ultimate generation by up to 9%.",
    45: "Increases Critical Strike Rating by up to 657.",
    46: "Increases Penetration by up to 900.",
    47: "Increases damage done by up to 1.2%.",
    48: "Increases healing done by up to 2.6%.",
    49: "Increases duration of buffs and debuffs by up to 4.4%.",
    50: "Reduces damage taken by up to 2.9%.",
    51: "Increases Max Health by up to 3.6%.",
    52: "Reduces ability cooldowns by up to 2.6%.",
    53: "Increases Ultimate generation by up to 9%.",
    54: "Increases Critical Strike Rating by up to 657.",
    55: "Increases Penetration by up to 900.",
    56: "Increases damage done by up to 1.2%.",
    57: "Increases healing done by up to 2.6%.",
    58: "Increases duration of buffs and debuffs by up to 4.4%.",
    59: "Reduces damage taken by up to 2.9%.",
    60: "Increases Max Health by up to 3.6%.",
}


def validate_savedvariables_structure(content):
    stack = []
    in_string = False
    escaped = False
    saw_table = False
    for char in content:
        if in_string:
            if escaped:
                if char == '"':
                    raise ValueError("Escaped quotes are not supported by the SavedVariables importer")
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
            elif char in "{}":
                raise ValueError("Braces in strings are not supported by the SavedVariables importer")
            elif char in "\r\n":
                raise ValueError("Unterminated SavedVariables string")
            continue
        if char == '"':
            in_string = True
        elif char in "{[":
            stack.append(char)
            saw_table = saw_table or char == "{"
        elif char in "}]":
            expected = "{" if char == "}" else "["
            if not stack or stack.pop() != expected:
                raise ValueError("Unbalanced SavedVariables delimiters")
    if stack or in_string or not saw_table:
        raise ValueError("Incomplete SavedVariables table")
    for field in ("Scans", "Purchases", "Gear", "TraitResearch"):
        key = f'["{field}"]'
        if key in content and not re.search(re.escape(key) + r'\s*=\s*\{', content):
            raise ValueError(f"SavedVariables {field} must be a table")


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
        observed = number(field(block, "Time"), "Time", 1, LATEST_TIME)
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
                "purchased_at": number(field(block, "Time"), "purchase Time", 1, LATEST_TIME)}

    def collect(table, kind, parse):
        records = []
        for block in re.findall(r"\{([^{}]*)\}", table_text(content, table)):
            try:
                records.append(parse(block))
            except ValueError as error:
                rejected.append((kind, str(error), block.strip()))
        return records

    return collect("Scans", "observation", observation), collect("Purchases", "purchase", purchase)

def clean_name(name):
    """Remove ESO's grammar marks, such as ^n and ^ns."""
    return re.sub(r"\^[a-zA-Z]+", "", name or "").strip()


def blocks(content, table):
    for block in re.findall(r"\{([^{}]*)\}", table_text(content, table)):
        yield dict((key, int(number) if number else text)
                   for key, text, number in re.findall(r'\["(\w+)"\]\s*=\s*(?:"([^"]*)"|(\d+))', block))


def icon_address(icon):
    icon = re.sub(r"\.dds$", ".png", icon.strip(), flags=re.IGNORECASE)
    return f"https://esoicons.uesp.net/{icon.lstrip('/')}" if icon.lstrip("/").startswith("esoui/") else icon


def parse_gear(content):
    gear = []
    for item in blocks(content, "Gear"):
        if "Slot" not in item or not item.get("Name"):
            continue
        trait = item.get("TraitId", 0)
        trait = trait if 0 <= trait <= 60 else 0
        gear.append({
            "slot_id": item["Slot"], "game_item_id": item.get("ItemId", 0), "item_name": clean_name(item["Name"]),
            "item_link": item.get("Link", ""), "quality": item.get("Quality", 1), "trait_id": trait, "set_name": item.get("SetName") or None,
            "enchantment_description": item.get("Enchant") or None, "item_icon": icon_address(item.get("Icon", "")) or None,
            "trait_name": item.get("TraitName") or ESO_TRAIT_NAMES.get(trait),
            "trait_description": item.get("TraitDesc") or DEFAULT_TRAIT_DESCRIPTIONS.get(trait),
            "armor_rating": item.get("Armor", 0), "weapon_power": item.get("Power", 0),
        })
    return gear


def parse_research(content):
    def moment(seconds):
        try:
            return time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(seconds)) if seconds else None
        except (OverflowError, OSError, ValueError):
            return None

    return [{
        "crafting_type": row.get("CraftingType") or craft_for(row["EquipmentType"]), "equipment_type": row["EquipmentType"],
        "trait_id": row["TraitId"], "trait_name": row.get("TraitName") or ESO_TRAIT_NAMES.get(row["TraitId"], "Unknown"),
        "research_status": row["Status"].upper(), "started_at": moment(row.get("StartedAt")), "completes_at": moment(row.get("CompletesAt")),
    } for row in blocks(content, "TraitResearch")
        if row.get("EquipmentType") and "TraitId" in row and str(row.get("Status", "")).upper() in ("COMPLETED", "RESEARCHING", "UNKNOWN")]


def craft_for(equipment):
    for craft, names in CRAFTS.items():
        if equipment in names:
            return craft
    return "Jewelry"


def parse_character(content):
    """The character that wrote the file, or None."""
    def field(name, default):
        match = re.search(r'\["' + name + r'"\]\s*=\s*(?:"([^"]*)"|(\d+))', content)
        return default if not match else match.group(1) if match.group(1) is not None else int(match.group(2))

    name = field("PlayerName", "")
    if not name:
        return None
    return {"character_name": name, "class": CLASSES.get(field("PlayerClass", 1), "Dragonknight"), "level": field("PlayerLevel", 50),
            "alliance": field("PlayerAlliance", 1), "master_crafter": field("IsMasterCrafter", 0)}


def parse_roster(content):
    """The ESO account and its characters, or None. Addons before 1.8.0 don't save them."""
    def field(name, pattern):
        match = re.search(r'\["' + name + r'"\]\s*=\s*' + pattern, content)
        return match.group(1) if match else ""

    account, server, saved = field("Account", r'"([^"]*)"'), field("Megaserver", r'"([^"]*)"'), field("RosterTime", r"(\d+)")
    characters = {}
    for item in blocks(content, "Roster"):
        number, name, level, alliance = str(item.get("Id", "")), clean_name(str(item.get("Name", ""))), item.get("Level"), item.get("Alliance")
        if re.fullmatch(r"[1-9]\d{0,19}", number) and name:
            characters[number] = {"id": number, "name": name, "class": CLASSES.get(item.get("Class")),
                                  "level": level if level in range(1, 51) else None, "alliance": alliance if alliance in (1, 2, 3) else None}
    if not account.startswith("@") or server not in ("NA", "EU") or not saved or not characters:
        return None
    return {"account": account, "server": server, "captured_at": int(saved), "characters": list(characters.values())}


def parse_character_id(content):
    match = re.search(r'\["CharacterId"\]\s*=\s*"([1-9]\d{0,19})"', content)
    return match.group(1) if match else None


def write_whole(folder, path, data, unchanged=lambda: True):
    """Write a complete file beside the old one, then swap them, so a full disk can't cut either short."""
    staged = None
    try:
        with tempfile.NamedTemporaryFile(dir=folder, prefix=".esotrade-", delete=False) as file:
            staged = file.name
            file.write(data)
            file.flush()
            os.fsync(file.fileno())
        if not unchanged():
            return False
        os.replace(staged, path)
        staged = None
        return True
    finally:
        if staged:
            os.unlink(staged)


def back_up(folder, data):
    """Keep a compressed copy of a file before scans are cleared from it."""
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, f"ESOTrade-{hashlib.sha256(data).hexdigest()[:16]}.lua.gz")
    if not os.path.exists(path):
        write_whole(folder, path, gzip.compress(data))
    return path


def clear_scans(path, data):
    """Empty the queued scans and purchases. Returns the new bytes, or None if the game wrote the file meanwhile."""
    content = data.decode("utf-8")
    for name in ("Scans", "Purchases"):
        text = table_text(content, name)
        if text.strip():
            start = re.search(r'\["' + name + r'"\]\s*=\s*\{', content).end()
            content = content[:start] + content[start + len(text):]
    cleared = content.encode("utf-8")

    def unchanged():
        with open(path, "rb") as file:
            return file.read() == data

    return cleared if write_whole(os.path.dirname(os.path.abspath(path)), path, cleared, unchanged) else None
