# Design rules

The site should look and read like a tool made by a player for other players. If a sentence, icon or border could be removed and nobody would miss it, remove it. This replaces the earlier "Gilded Exchange" direction; the files in `docs/design/issue-132` are kept as history only.

## Words

- A page has a title and at most one short sentence under it. Most pages need only the title.
- Say what the thing is. No slogans, no lists of three benefits, no scene-setting, no congratulating the user.
- ESO words are for real names: items, sets, traits, zones, guild traders, alliances, C.O.D. mail. Don't use them as decoration.

| Use | Don't use |
| --- | --- |
| price, offer | bounty |
| characters | roster |
| gear | loadout |
| server | realm, megaserver |
| guild trader | kiosk |
| seller, buyer | merchant, adventurer |
| listing, last seen | observation, scan, logged, parsed |
| Unknown location, Unknown guild | an invented place or guild name |

- Sentence case everywhere. No emoji and no all-caps labels.
- Buttons say what happens: "Post request", "Clear filters".
- Errors say what went wrong and what to do: "Couldn't load listings. Try again."
- An empty page and a search without matches are different messages.

`frontend/src/__tests__/copy.test.js` fails when a banned word appears in the interface.

## Look

- One sans-serif family. Hierarchy comes from size and weight.
- Separate things with space or one thin line. Don't put boxes inside boxes.
- At most one gold button per view. Everything else is a plain button or a link.
- Icons only where they carry meaning, such as item art, close and sort direction. No icon next to a heading.
- No gradients, glows, shadows, corner brackets or small label above a title.
- Item art and quality colors are the only decoration. Quality always has a text label too.
- Lists of things with prices are tables on wide screens and two-line rows on phones.

## Colors

| Token | CSS Variable / Tailwind Utility | Value | Use |
| --- | --- | --- | --- |
| Background | `--background` / `bg-background` | `#111214` | Main canvas |
| Recess | `--recess` / `bg-recess` | `#0b0c0e` | Inputs and icon wells |
| Card | `--card` / `bg-card` | `#19191b` | Main content surfaces |
| Secondary | `--secondary` / `bg-secondary` | `#202022` | Raised/selected group surfaces |
| Surface Elevated | `--surface-elevated` / `bg-surface-elevated` | `#26241d` | Warm hover/active row and tab highlight surface |
| Surface Subtle | `--surface-subtle` / `bg-surface-subtle` | `#171719` | Recessed equipment and summary wells |
| Foreground | `--foreground` / `text-foreground` | `#efe5cf` | Main content |
| Muted foreground | `--muted-foreground` / `text-muted-foreground` | `#afa797` | Secondary text |
| Primary | `--primary` / `text-primary`, `bg-primary` | `#e6c15a` | Main button, selection and links |
| Primary foreground | `--primary-foreground` / `text-primary-foreground` | `#171510` | Text on gold buttons |
| Primary hover | `--primary-hover` / `bg-primary-hover`, `text-primary-hover` | `#f0d07a` | Interactive gold hover state and emphasized totals |
| Border | `--border` / `border-border` | `#403c33` | Decorative separators |
| Border accent | `--border-accent` / `border-border-accent` | `#867044` | Selected and hovered edges |
| Border subtle | `--border-subtle` / `border-border-subtle` | `#665132` | Subtle dividers |
| Input boundary | `--input` / `border-input` | `#8c806b` | Essential field edges |
| Focus | `--ring` / `outline-ring` | `#e6c15a` | Unobscured keyboard outline |

### ESO Item Quality, Status, and Alliance Tokens

All semantic foreground, status, and ESO quality tokens maintain $\ge 4.5:1$ contrast across `--background`, `--recess`, `--card`, `--secondary`, and `--surface-elevated`:

| Category | Token | CSS Variable / Tailwind Utility | Value | Use |
| --- | --- | --- | --- | --- |
| Quality 1 (Normal / Trash) | Normal | `--quality-normal` / `text-quality-normal`, `border-quality-normal` | `#d1d5db` | Normal quality item labels and borders |
| Quality 2 (Fine) | Fine | `--quality-fine` / `text-quality-fine`, `border-quality-fine` | `#4ade80` | Fine (green) item labels and borders |
| Quality 3 (Superior) | Superior | `--quality-superior` / `text-quality-superior`, `border-quality-superior` | `#60a5fa` | Superior (blue) item labels and borders |
| Quality 4 (Epic) | Epic | `--quality-epic` / `text-quality-epic`, `border-quality-epic` | `#c084fc` | Epic (purple) item labels and borders |
| Quality 5 (Legendary) | Legendary | `--quality-legendary` / `text-quality-legendary`, `border-quality-legendary` | `#e6c15a` | Legendary (gold) item labels and borders |
| Status | Success / Deal | `--status-success` / `text-status-success` | `#81d6a1` | Below-average deal indicators and completion feedback |
| Status | Warning / Stale | `--status-warning` / `text-status-warning` | `#f0c36d` | Old listings and claims about to expire |
| Status | Info | `--status-info` / `text-status-info` | `#7dd3fc` | Informational text |
| Status | Destructive | `--destructive` / `text-destructive` | `#fb9292` | Error banners and destructive actions |
| Alliance | Aldmeri Dominion | `--alliance-ad` / `text-alliance-ad` | `#e6c15a` | Aldmeri Dominion semantic accent |
| Alliance | Ebonheart Pact | `--alliance-ep` / `text-alliance-ep` | `#f87171` | Ebonheart Pact semantic accent |
| Alliance | Daggerfall Covenant | `--alliance-dc` / `text-alliance-dc` | `#60a5fa` | Daggerfall Covenant semantic accent |

### Control Height and Spacing Scales

- **Control heights**: `--control-xs` (`32px` / `2rem`), `--control-sm` (`36px` / `2.25rem`), `--control-md` (`40px` / `2.5rem`), `--control-lg` (`44px` / `2.75rem`).
- **Spacing steps**: `--space-1` (`4px`), `--space-2` (`8px`), `--space-3` (`12px`), `--space-4` (`16px`), `--space-6` (`24px`), `--space-8` (`32px`).

Tokens live in `frontend/src/styles/tokens.css`. Don't write raw hex colors in components.

## Before merging a UI change

- Text and controls keep the contrast checked in `design-tokens.test.js`.
- Everything works with a keyboard, and focus returns to where it was when a dialog closes.
- Check 375px and 1440px wide, plus loading, empty and error states. Nothing scrolls sideways.
- Item icons go through `/api/icons/:filename`, never straight to another site.
- Never add made-up listings to a real database to make a page look full.
