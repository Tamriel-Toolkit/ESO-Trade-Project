# Marketplace links and saved searches

A Marketplace URL identifies the market, submitted search, refinements, sort and page. Players can share the URL, reload it, or use Back and Forward. A saved search records its criteria and reopens at page one. Each result describes an observed offer with an uncertain availability.

## Query contract

| Parameter | Meaning |
| --- | --- |
| `server`, `platform` | Omitted fields default to `NA` and `PC`. `/marketplace` without any query opens the market chosen in Settings. The released browsing contract accepts PC/Mac North America. Explicit EU, Xbox and PlayStation values survive bookmarks and presets. The page offers a deliberate switch to PC/Mac North America and skips the listings request until then. The API returns 422 with code `unsupported_market` for unsupported scopes. |
| `search` | Up to 160 characters of observed or catalog item name. Search or Enter submits the text and trims outer whitespace. Typing and paste leave the URL untouched until submission. |
| `set` | Exact, case-insensitive catalog set name, up to 160 characters. |
| `category`, `subcategory` | Catalog taxonomy. Legacy `Armor` and `Weapon` map to `Apparel` and `Weapons`. Subcategory requires a category. |
| `slot` | `head`, `neck`, `chest`, `shoulders`, `hands`, `waist`, `legs`, `feet`, `ring`, `one-hand`, `two-hand`, `main-hand`, `off-hand`. |
| `weight`, `weapon` | Armor weight or weapon type from the catalog. Exact weapon types include staves by element and shield. |
| `trait`, `rarity` | Supported trait name and quality from `1` to `5`. |
| `location`, `max_age` | Location substring and optional observed age of `1`, `3`, `7`, `14` or `30` days. The default includes the entire active observation window. |
| `sort` | `newest` (default). The `price_asc` / `price_desc` pair orders by per-item gold. The `stack_asc` / `stack_desc` pair orders by stack purchase cost. Legacy `trait_asc`, `trait_desc`, `rarity_asc`, `rarity_desc` and `value_index` remain available. |
| `deals`, `min_value_index` | `deals=1` applies the stored positive threshold up to 100. The browser keeps the effective value so the recipient's preference preserves the shared criteria. |
| `page` | One-based page number. Page 1, empty criteria and the default sort are omitted. Filter, sort, page-size and preset changes return to page 1. An out-of-range page is replaced by the last valid page. |

Legacy `view=catalog` links canonicalize to `view=listings`. Normalization preserves unrelated parameters, the URL hash and router state. Old presets can carry `deals_only` and `view=catalog`. A legacy preset with only a name and view reopens as an item-name search. Newly saved, explicitly empty searches retain an empty item filter. Signed-in users can name, reopen, pin and delete their private presets. A guest can enter sign-in from the current search and return to it.

## Ordering and data

The listings API accepts `limit` from 1 through 100 and a nonnegative safe integer `offset`. Invalid limits, offsets, sort values and equipment enums receive HTTP 400. Within each response SQLite calculates the total and page against one snapshot. All sort orders break final ties by ascending group row ID. Legacy quality/trait sorts use descending value index before the ID, and value-index sorting uses ascending unit price before the ID. Group row IDs can change as the underlying observations change. Share the browse URL for the complete criteria.

Separate page requests read the active observations at their respective request times. An acknowledged upload, exact purchase, expiry or retention cutoff can change which rows appear between pages. The browser discards superseded results, serializes background requests, and lets the player choose when to display a changed ordering. An unsuccessful refresh keeps a previous result visible for its own query.

Native offers carry exact stack gold and item count. Unit price is computed from those values and displayed to two decimal places. The server supports older records with a stored per-item quote. A recorded player position appears as **Observed near**. Missing or invalid observation times appear as unknown.

## Exact equipment matching

Set identity uses `items.set_name` with `metadata.set.name` as its fallback. Slot, weight and weapon filtering use ESO equip, armor and weapon type IDs from catalog metadata. Missing equipment metadata cannot confirm an exact match. Build links use the recorded set and equipment labels. Research links map the crafting discipline, equipment line, trait and realm into the same filter contract. A generic destruction-staff record constrains the family. [ESO UI API reference](https://github.com/esoui/esoui/blob/live/ESOUIDocumentation.txt)

A PC/Mac North America search for a Bloodthirsty Deadly Strike ring can be shared as `/marketplace?server=NA&platform=PC&set=Deadly+Strike&category=Jewelry&subcategory=Ring&slot=ring&trait=Bloodthirsty`.

## Verification

Run `npm --prefix frontend test`, `npm --prefix backend test` and `npm --prefix frontend run build`. The API integration exercises valid and unsupported scopes, stable sort/page behavior, true totals and exact equipment against a disposable database.
