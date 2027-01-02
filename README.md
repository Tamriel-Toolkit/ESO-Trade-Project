# ESO Marketplace

A website for *The Elder Scrolls Online* players that answers two questions: what does my character still need, and which guild trader sells it?

- **Prices:** search guild trader listings, with price history and the typical price of each item.
- **Builds:** choose a build and a character to get a shopping list, grouped by trader.
- **Characters:** gear and trait research, read from the game by an addon.

![A build with its shopping list](docs/design/readme/build.jpg)

Using the site needs no installation, and looking up prices needs no account. It isn't online yet. This is a fan project, not affiliated with ZeniMax Online Studios.

## Where the data comes from

| Data | Source |
|---|---|
| Items, sets and icons | [UESP](https://en.uesp.net), imported as a catalog |
| Listings and prices | Players who visit a guild trader with the ESOTrade addon |
| Characters, gear and research | The same addon, for your own account only |

Every listing was seen in the game by someone. The site never makes up listings, prices or guilds. They are asking prices, and a listing may have sold since it was last seen.

```text
ESO + addon ──> ESOTrade.lua ──> uploader ──> API ──> SQLite <── UESP catalog
 (player's PC)                 (player's PC)   │
                                            website
```

| Folder | What it does |
|---|---|
| [`addon/ESOTrade`](addon/ESOTrade) | Lua addon. Saves the listings and characters you see in the game. |
| [`backend`](backend/README.md) | Express API and SQLite database. |
| [`backend/data-pipeline`](backend/data-pipeline/README.md) | Python: the catalog import, and the uploader that sends scans to the site. |
| [`frontend`](frontend/README.md) | The website, in React and Vite. |
| [`deploy`](docs/DEPLOYMENT.md) | Caddy and Docker setup for a server. |

## Run it on your PC

You need [Node.js 24](https://nodejs.org). The catalog import and uploader also need Python 3.11.

1. Start the API. It creates an empty database on first start.

   ```bash
   cd backend
   cp .env.example .env
   npm ci
   npm start
   ```

2. In a second terminal, start the website, then open http://localhost:5173.

   ```bash
   cd frontend
   npm ci
   npm run dev
   ```

The site works at this point, but has no items or prices. To add items, follow [Master catalog workflow](backend/data-pipeline/README.md#master-catalog-workflow). To add prices, follow the [scan guide](docs/USER_CROWDSOURCING_GUIDE.md).

Each clone or Git worktree needs its own `npm ci` in both folders.

### If something goes wrong

- **`Cannot find module`:** run `npm ci` in that folder.
- **The site opens but nothing loads:** the API isn't running, or not on port 5001. The website's dev server sends `/api` there.
- **Scans don't arrive:** run the uploader with `--status` to see what is waiting and why.

## Tests

```bash
cd backend && npm test
cd frontend && npm test && npm run build
```

The Python tests and everything else that runs on a pull request are in [Testing](backend/TESTING.md) and [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

## More

- [Contributing](CONTRIBUTING.md) and [how issues and pull requests are handled](docs/GITHUB_WORKFLOW.md)
- [Design guide](docs/DESIGN_SYSTEM.md): fonts, colors, motion and wording
- [Putting it online](docs/DEPLOYMENT.md), [database](docs/DatabaseSchema.md) and [dependencies](docs/DEPENDENCIES.md)
- [How listings expire](docs/LISTING_LIFECYCLE.md), [how prices are worked out](docs/PRICE_HISTORY.md) and [how search works](docs/MARKETPLACE_SEARCH.md)

The project has no license yet, so ask before reusing the code elsewhere.
