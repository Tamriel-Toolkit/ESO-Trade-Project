# Price history and typical prices

Every distinct listing is recorded once in `listing_price_history` and kept permanently. It stores the listing ID, item, quality, trait, level, price each, quantity, server and the time it was first seen. It does not store seller or guild names.

These are asking prices. A listing that disappears may have sold, expired or been taken down, so the site never calls them sale prices.

## How a typical price is worked out
1. Listings are compared only with the same item, server, quality, trait and level.
2. Listings first seen in the last 90 days are used.
3. The median is found, and prices more than 4 times above or below it are ignored.
4. The typical price is the median of what is left. The range is its lowest and highest price.
5. With fewer than 5 samples there is no typical price and no deal rating. The page says there is not enough data.

The rules live in `backend/price_history.sql` and `backend/price_refresh.sql`, which the API and the desktop importer both run. Results are saved in `listing_price_stats` and updated when new listings arrive, and once a day for the rest.

## API fields
Marketplace listings return `typical_price`, `typical_low_price`, `typical_high_price`, `price_sample_count`, `price_first_seen_at`, `price_last_seen_at` and `value_index`. `value_index` is the typical price divided by the listing's price, so 1.25 means 20% below typical. It is null when there is not enough data.

Build deals return `typical_price`, `price_sample_count` and `discount_percent` from the same data.
