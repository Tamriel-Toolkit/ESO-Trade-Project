# ESO Marketplace website

React 19, Vite and Tailwind 4. It talks to the API in [`backend`](../backend/README.md), so start that first.

## Environment Configuration

Copy `frontend/.env.example` to `frontend/.env` (or `frontend/.env.local`):

```bash
cp frontend/.env.example frontend/.env
```

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | empty | Build-time origin for API and cached icons. Leave empty for the Vite dev proxy or a production reverse proxy serving `/api`. For a separate API host, use its origin (e.g. `https://api.example.com`) without a path. It must share the website's domain (e.g. `api.example.com` for `example.com`), or browsers won't send the session cookie. Rebuild after changing. |

> **Note**: Vite only exposes environment variables prefixed with `VITE_` to client-side code via `import.meta.env.VITE_*`.

## Development

```bash
npm ci
npm run dev     # http://localhost:5173, sends /api to http://localhost:5001
npm test        # component tests
npm run lint
npm run build
```

## Where things are

| Folder | Contents |
|---|---|
| `src/pages` | One file per page. Routes are in `src/App.jsx`. |
| `src/components` | Parts shared by pages. |
| `src/lib` | Logic without any display, such as planning a shopping trip. |
| `src/styles` | `tokens.css` holds every color. Other files use its names. |
| `src/__tests__` | Tests. Two of them check the text contrast and the wording of the whole site. |

Read the [design guide](../docs/DESIGN_SYSTEM.md) before changing how something looks or reads.
