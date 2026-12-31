# Marketplace search

## Matching
Every word has to appear somewhere in the item's name, in any order. Upper and lower case, apostrophes, accents and punctuation are ignored, so `mothers sorrow` and `Sorrow, Mother's` both find `Mother's Sorrow`. The catalog name and the names the item was listed under both count. The item search uses the same rule.

## How it stays fast
- `offersSql` in `backend/marketplace_filters.js` groups identical stacks into offers. Its columns match `idx_native_listing_offers`, so SQLite reads only the index.
- Search, category, set and equipment filters pick matching items first, then only those items' listings are read.
- Item details and names are looked up for the rows on the page, not for every match.
- `listing_names` holds each name an item was listed under. Triggers add names as listings arrive, so a new listing can be found at once.

`offersSql` must follow the same rules as the `guild_trader_active_listings` view. `test_market_search.js` compares them.

## Speed
Run `npm run bench:search` in `backend`. It builds test data in a temporary folder and never opens the real database.

Measured on the development machine on 31 December 2026 with 200,000 listings and 20,000 items. Each time covers the results and the count, and is the median of 5 requests.

| Search | Before | After |
|---|---|---|
| No filters | 2,064 ms | 205 ms |
| One word | 1,933 ms | 116 ms |
| Best deals | 2,007 ms | 255 ms |
| Deals only | 2,167 ms | 211 ms |
| Trait | 2,008 ms | 253 ms |
| Category and quality | 2,014 ms | 94 ms |
| Page 5,000 | 7,755 ms | 384 ms |
