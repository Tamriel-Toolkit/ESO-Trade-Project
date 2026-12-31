-- Everything outside the shared market files, as it stood when migrations began.
-- Never edit this file once released: its checksum is stored in every database.
-- To change the schema, add a new numbered file and list it in migrations.js.

CREATE TABLE IF NOT EXISTS items (
    game_item_id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT,
    subcategory TEXT,
    rarity INTEGER DEFAULT 1,
    type TEXT,
    set_name TEXT,
    icon TEXT,
    metadata TEXT,
    icon_url TEXT
);

CREATE INDEX IF NOT EXISTS idx_items_name ON items(name);

CREATE INDEX IF NOT EXISTS idx_items_category ON items(category);

CREATE INDEX IF NOT EXISTS idx_items_set_name ON items(set_name);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    eso_handle TEXT,
    api_token TEXT UNIQUE,
    role TEXT DEFAULT 'user',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

CREATE TABLE IF NOT EXISTS upload_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    expires_at INTEGER NOT NULL,
    last_used_at INTEGER
);

CREATE TABLE IF NOT EXISTS saved_searches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    filter_params TEXT NOT NULL,
    is_pinned INTEGER NOT NULL DEFAULT 0 CHECK(is_pinned IN (0, 1)),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_saved_searches_user ON saved_searches(user_id, is_pinned);

CREATE TABLE IF NOT EXISTS characters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER DEFAULT 1,
    name TEXT UNIQUE NOT NULL,
    class TEXT,
    level INTEGER DEFAULT 50,
    alliance INTEGER DEFAULT 1,
    is_master_crafter INTEGER DEFAULT 0,
    master_crafter_unlocked INTEGER DEFAULT 0,
    last_sync_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS knowledge (
    character_id INTEGER,
    game_item_id INTEGER,
    is_known INTEGER DEFAULT 1,
    learned_at TEXT DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (character_id, game_item_id),
    FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE,
    FOREIGN KEY (game_item_id) REFERENCES items(game_item_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS character_gear (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id INTEGER NOT NULL,
    slot_id INTEGER NOT NULL,
    game_item_id INTEGER NOT NULL,
    item_name TEXT NOT NULL,
    item_link TEXT NOT NULL,
    quality INTEGER DEFAULT 1,
    trait_id INTEGER DEFAULT 0,
    set_name TEXT,
    enchantment_description TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    item_icon TEXT,
    trait_name TEXT,
    trait_description TEXT,
    armor_rating INTEGER DEFAULT 0,
    weapon_power INTEGER DEFAULT 0,
    FOREIGN KEY(character_id) REFERENCES characters(id) ON DELETE CASCADE,
    UNIQUE(character_id, slot_id)
);

CREATE TABLE IF NOT EXISTS guild_trader_listings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_item_id INTEGER,
    item_name TEXT,
    server TEXT,
    seller_name TEXT DEFAULT '@Unknown',
    price REAL,
    total_price INTEGER,
    quantity INTEGER,
    active_stacks INTEGER DEFAULT 1,
    guild_name TEXT,
    location TEXT,
    level INTEGER DEFAULT 1,
    quality INTEGER DEFAULT 1,
    trait_id INTEGER DEFAULT 0,
    expires_at TEXT,
    discovered_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (game_item_id) REFERENCES items(game_item_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_inventory (
    character_id INTEGER NOT NULL,
    game_item_id INTEGER NOT NULL,
    quantity INTEGER DEFAULT 1,
    PRIMARY KEY (character_id, game_item_id),
    FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE,
    FOREIGN KEY (game_item_id) REFERENCES items(game_item_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS watchlists (
    character_id INTEGER NOT NULL,
    game_item_id INTEGER NOT NULL,
    target_price INTEGER NOT NULL,
    is_notified INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (character_id, game_item_id),
    FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE,
    FOREIGN KEY (game_item_id) REFERENCES items(game_item_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS builds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    title TEXT NOT NULL,
    description TEXT,
    class TEXT NOT NULL,
    role TEXT NOT NULL,
    author TEXT,
    source_url TEXT,
    is_curated INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS build_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    build_id INTEGER NOT NULL,
    slot_id INTEGER NOT NULL,
    slot_name TEXT NOT NULL,
    game_item_id INTEGER,
    item_name TEXT NOT NULL,
    set_name TEXT NOT NULL,
    item_type TEXT,
    item_icon TEXT,
    trait_id INTEGER DEFAULT 0,
    trait_name TEXT,
    enchantment TEXT,
    quality INTEGER DEFAULT 4,
    is_tradeable INTEGER DEFAULT 1,
    source_location TEXT,
    armor_weight TEXT,
    weapon_type TEXT,
    FOREIGN KEY (build_id) REFERENCES builds(id) ON DELETE CASCADE,
    UNIQUE (build_id, slot_id)
);

CREATE TABLE IF NOT EXISTS user_saved_builds (
    user_id INTEGER NOT NULL,
    build_id INTEGER NOT NULL,
    saved_at TEXT DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, build_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (build_id) REFERENCES builds(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS character_trait_research (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id INTEGER NOT NULL,
    crafting_type TEXT NOT NULL,
    equipment_type TEXT NOT NULL,
    trait_id INTEGER NOT NULL,
    trait_name TEXT NOT NULL,
    research_status TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK(research_status IN ('UNKNOWN', 'RESEARCHING', 'COMPLETED')),
    started_at TEXT,
    completes_at TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE,
    UNIQUE (character_id, equipment_type, trait_id)
);

CREATE TABLE IF NOT EXISTS trade_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    request_type TEXT NOT NULL CHECK(request_type IN ('CRAFTING', 'WTB')),
    server TEXT NOT NULL DEFAULT 'NA' CHECK(server IN ('NA', 'EU')),
    buyer_character_id INTEGER,
    buyer_display_handle TEXT NOT NULL,
    game_item_id INTEGER NOT NULL,
    item_name TEXT NOT NULL,
    category TEXT,
    subcategory TEXT,
    quantity INTEGER DEFAULT 1,
    quality INTEGER DEFAULT 1 CHECK(quality BETWEEN 1 AND 5),
    trait_id INTEGER DEFAULT 0,
    trait_name TEXT,
    style_id INTEGER DEFAULT 0,
    style_name TEXT,
    set_name TEXT,
    level_req INTEGER DEFAULT 50,
    cp_req INTEGER DEFAULT 160,
    offered_gold_price INTEGER NOT NULL CHECK(offered_gold_price > 0),
    delivery_notes TEXT,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'FULFILLED', 'CANCELLED', 'EXPIRED')),
    claimed_by_user_id INTEGER,
    claimed_by_handle TEXT,
    claimed_at TEXT,
    claim_expires_at TEXT,
    fulfilled_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (claimed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (game_item_id) REFERENCES items(game_item_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_seller_listing
ON guild_trader_listings (game_item_id, server, guild_name, seller_name, price, quantity, level, quality, trait_id);

CREATE INDEX IF NOT EXISTS idx_listings_game_item_id ON guild_trader_listings(game_item_id);

CREATE INDEX IF NOT EXISTS idx_listings_expires_at ON guild_trader_listings(expires_at);

CREATE INDEX IF NOT EXISTS idx_listings_server_item ON guild_trader_listings(server, game_item_id);

CREATE INDEX IF NOT EXISTS idx_listings_server ON guild_trader_listings(server);

CREATE INDEX IF NOT EXISTS idx_build_items_build_id ON build_items(build_id);

CREATE INDEX IF NOT EXISTS idx_builds_class_role ON builds(class, role);

CREATE INDEX IF NOT EXISTS idx_trait_research_lookup ON character_trait_research(character_id, research_status, equipment_type, trait_id);

CREATE INDEX IF NOT EXISTS idx_trade_requests_status ON trade_requests(status, server, request_type);

CREATE INDEX IF NOT EXISTS idx_trade_requests_user ON trade_requests(user_id);

CREATE INDEX IF NOT EXISTS idx_trade_requests_claimed ON trade_requests(claimed_by_user_id);

CREATE INDEX IF NOT EXISTS idx_trade_requests_item ON trade_requests(game_item_id);

CREATE TRIGGER IF NOT EXISTS trg_purge_expired_listings_insert
AFTER INSERT ON guild_trader_listings
WHEN NEW.expires_at IS NOT NULL AND datetime(NEW.expires_at) < datetime('now')
BEGIN
    DELETE FROM guild_trader_listings WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_purge_expired_listings_update
AFTER UPDATE OF expires_at ON guild_trader_listings
WHEN NEW.expires_at IS NOT NULL AND datetime(NEW.expires_at) < datetime('now')
BEGIN
    DELETE FROM guild_trader_listings WHERE id = NEW.id;
END;

-- Tidy databases from before migrations. On a new database these change nothing.
DROP TABLE IF EXISTS item_prices;
DROP INDEX IF EXISTS idx_unique_listing;
UPDATE guild_trader_listings SET total_price = ROUND(price * quantity) WHERE total_price IS NULL;
UPDATE character_gear SET item_icon = REPLACE(item_icon, '.dds', '.png') WHERE item_icon LIKE '%.dds';
-- Sessions and account keys from before hashing were readable by the page, so they stop working.
-- Nothing reads api_token any more, but older databases require a value in it.
DELETE FROM sessions WHERE length(token) != 64 OR token GLOB '*[^0-9a-f]*';
UPDATE users SET api_token = 'unused-' || id WHERE api_token NOT LIKE 'unused-%';
