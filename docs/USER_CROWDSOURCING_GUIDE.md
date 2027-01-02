# Native ESOTrade Scan Guide

Live listing observations come only from the ESOTrade addon.

You need the game on PC or Mac, and [Python 3.11](https://www.python.org/downloads/) or newer for the uploader.

1. [Download this project](https://github.com/Tamriel-Toolkit/ESO-Trade-Project/archive/refs/heads/main.zip) and unpack it.
2. Copy the `addon/ESOTrade` folder into `Documents/Elder Scrolls Online/live/AddOns`, so that `AddOns/ESOTrade/ESOTrade.txt` exists. Then turn on ESO Trade Addon under Add-Ons in the game.
3. Sign in on the website and make an upload key, on the Characters page or in Settings.
4. Open a terminal in the unpacked folder and start the uploader with your key and the site's address. Leave it running.

   Windows (PowerShell):

   ```powershell
   $env:ESOTRADE_AUTH_TOKEN = "your upload key"
   $env:ESOTRADE_SERVER_URL = "the site's address"
   python backend\data-pipeline\watcher.py
   ```

   Mac:

   ```bash
   export ESOTRADE_AUTH_TOKEN="your upload key"
   export ESOTRADE_SERVER_URL="the site's address"
   python3 backend/data-pipeline/watcher.py
   ```

5. Play a character, and visit guild traders to share their listings. Then log out or type `/reloadui`, which makes the game save the file. The uploader sends it within a few seconds.
6. Open Characters on the website and confirm your ESO account. All its characters are added, and their gear and research follow as you play each one. This needs addon 1.8.0 and the PC servers (NA or EU).

To see what is still waiting and why, run it with `--status`. If your file is somewhere unusual, add `--file "/path/to/ESOTrade.lua"`.

Scans wait on your PC if you are offline or have no key yet. Items the site doesn't know wait until its item list is updated, while everything else goes through.

## Listing availability

Each scanned listing keeps its real ESO ID, so repeating searches, changing
filters, or reloading does not invent additional stacks. A successful in-game
purchase captured by the addon removes that individual listing after the next
SavedVariables write/import. Opening or cancelling the purchase dialog, failed
purchases, timeouts, and uncorrelated purchase responses do not remove anything.
Keyboard/gamepad index purchases and AwesomeGuildStore's UID-based purchases
are observed through official hooks; the addon never initiates a purchase.

Listings also disappear at their reported ESO expiry, or after **30 days without
a genuine rescan**, whichever comes first. Automated cleanup removes their
stored records hourly while API reads hide them immediately. Purchases made by
players without the addon are not observable: the site is an observations-based
marketplace, not a guarantee that stock is still available. Ordinary filtered, unfiltered, or paged searches—including paging to the final
page or receiving zero results—never remove listings simply because they were
not returned. As documented in [Listing Lifecycle & Absence Feasibility](LISTING_LIFECYCLE.md)
(`#144`), the official ESO trading-house API does not establish snapshot or
completeness guarantees across paginated searches, so unseen listings are never
deleted by absence.

## Reliable remote delivery

The scan API accepts only **lifecycle version 1** in every environment. The current
watcher/importer sends this version automatically. Older contributors that send
an unversioned `listings` array must upgrade the addon and watcher/importer together;
there is no development or production bypass. An authenticated unsupported upload
returns HTTP 400 with `code: "UNSUPPORTED_SCAN_PROTOCOL"` and
`supported_lifecycle_version: 1`, before changing any characters or listings.
Unauthenticated uploads remain HTTP 401.

Do not convert old aggregate rows by inventing listing IDs. Previously stored
legacy listings remain readable under the existing expiry and native-takeover
rules; this protocol change does not delete or migrate them. A versioned upload
that names another account's character returns HTTP 403 and rolls back the whole
batch. Valid owner updates, exact-ID purchases, and repeat deliveries retain their
existing behavior.

Keys last 90 days and can only upload scans, gear and research. [How the uploader
works](../backend/data-pipeline/README.md#scan-uploader) covers its queue and retries.

## Release validation

Before promoting the draft lifecycle change, verify a real trader purchase on
keyboard and gamepad, an AwesomeGuildStore filtered purchase, a failure/cancel,
and a reload/remote retry. Check that only the purchased UID disappears and the
remaining identical stacks stay visible. Also verify how ESO assigns UIDs when
an item is withdrawn and relisted; the implementation fails closed on ambiguous
or contradictory identity and does not assume permanent global UID uniqueness.
The code was checked against ESO's live API 101051 documentation and executed
in a Lua 5.1 test harness, but these checks are not a live-game test.

API references: [ESO API documentation](https://github.com/esoui/esoui/blob/6639eb2adecc0480557d9068579319919a0c3fe6/ESOUIDocumentation.txt),
[stock purchase success handling](https://github.com/esoui/esoui/blob/6639eb2adecc0480557d9068579319919a0c3fe6/esoui/ingame/tradinghouse/tradinghouse_shared.lua),
[AwesomeGuildStore purchase integration](https://github.com/sirinsidiator/ESO-AwesomeGuildStore/blob/master/src/backend/activity/PurchaseItemActivity.lua).
