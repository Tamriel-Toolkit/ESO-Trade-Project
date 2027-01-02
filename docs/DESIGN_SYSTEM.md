# Design rules

The site should read like a tool made by a player and look like it belongs next to the game. The ESO feel comes from how it looks, never from the words. This replaces the earlier "Gilded Exchange" direction; the files in `docs/design/issue-132` are kept as history only.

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

The reference is ESO's own inventory, guild store and item tooltips.

- Titles (`h1`, `h2`) use Goudy Bookletter 1911. Everything else, including item names and prices, uses Sofia Sans Semi Condensed. Both are served from our own site under the SIL Open Font License; the license texts are in `frontend/public/licenses`.
- Item icons sit in a square slot. The slot's edge takes the item's quality color, which also rises faintly from the bottom of the slot (`--slot-wash`). Quality always has a text label too.
- Prices use the `Gold` component, which shows a coin. Screen readers and copied text get "744g".
- Categories are a row of item art, dimmed until hovered or chosen, like the tabs in the game's inventory.
- Item details are laid out like an item tooltip: centered icon, name in its quality color, trait, set bonuses, then the price.
- Gear is drawn with `ItemSlot`: one slot per piece, always in the game's order (armor, jewelry, weapons). `GearStrip` is the same thing in one line, for lists.
- A page about one thing (item, set, build, character) has one panel with a gold edge beside it. It holds what the visitor acts on: the price, the shopping list, their order. Only one such panel per page.
- Long forms are pages, not pop-ups. One line per thing, problems beside the field, and a draft kept on the device when there is a lot to fill in.
- Pop-ups are for a quick choice or a closer look, like picking a set or opening a listing.
- Steps are numbered with large title numerals. Nothing else is numbered.
- Price lines use `--price-average`, `--price-lowest` and `--price-highest`. Each line also has a label, and days without data are crossed by a dotted line, never a solid one.
- Every page's title starts at the same left edge.
- Lists are near-black panels on a slightly warmer page. One thin line separates rows. Lines that fade at both ends (`--rule`) belong under the page header and inside item details.
- Lists of things with prices are tables on wide screens and two-line rows on phones.
- Uppercase is only for the item name in item details.
- Plain is a fault too. Each main page has one thing worth remembering, made from item art, type or layout.
- No corner brackets, glows, crests, parchment, runes or invented emblems. No icon next to a heading, and no small label above a title.
- Never copy ZeniMax logos or their licensed fonts.

## Colors

| Token | CSS Variable / Tailwind Utility | Value | Use |
| --- | --- | --- | --- |
| Background | `--background` / `bg-background` | `#131010` | Main canvas |
| Recess | `--recess` / `bg-recess` | `#0a0a09` | Inputs and icon wells |
| Card | `--card` / `bg-card` | `#1a1816` | Main content surfaces |
| Secondary | `--secondary` / `bg-secondary` | `#25221d` | Raised/selected group surfaces |
| Surface Elevated | `--surface-elevated` / `bg-surface-elevated` | `#2e2620` | Warm hover/active row and tab highlight surface |
| Surface Subtle | `--surface-subtle` / `bg-surface-subtle` | `#161513` | Recessed equipment and summary wells |
| Foreground | `--foreground` / `text-foreground` | `#e8e3d0` | Main content |
| Muted foreground | `--muted-foreground` / `text-muted-foreground` | `#b3ad93` | Secondary text |
| Primary | `--primary` / `text-primary`, `bg-primary` | `#d8bf86` | Main button, selection and links |
| Primary foreground | `--primary-foreground` / `text-primary-foreground` | `#17130a` | Text on gold buttons |
| Primary hover | `--primary-hover` / `bg-primary-hover`, `text-primary-hover` | `#efdcae` | Interactive gold hover state and emphasized totals |
| Border | `--border` / `border-border` | `#38342b` | Decorative separators |
| Border accent | `--border-accent` / `border-border-accent` | `#7d6d49` | Selected and hovered edges |
| Border subtle | `--border-subtle` / `border-border-subtle` | `#574b35` | Subtle dividers |
| Input boundary | `--input` / `border-input` | `#7f775f` | Essential field edges |
| Focus | `--ring` / `outline-ring` | `#efdcae` | Unobscured keyboard outline |

### ESO Item Quality, Status, and Alliance Tokens

All semantic foreground, status, and ESO quality tokens maintain $\ge 4.5:1$ contrast across `--background`, `--recess`, `--card`, `--secondary`, and `--surface-elevated`:

| Category | Token | CSS Variable / Tailwind Utility | Value | Use |
| --- | --- | --- | --- | --- |
| Quality 1 (Normal / Trash) | Normal | `--quality-normal` / `text-quality-normal`, `border-quality-normal` | `#f2f0e8` | Normal quality item labels and borders |
| Quality 2 (Fine) | Fine | `--quality-fine` / `text-quality-fine`, `border-quality-fine` | `#3fcf22` | Fine (green) item labels and borders |
| Quality 3 (Superior) | Superior | `--quality-superior` / `text-quality-superior`, `border-quality-superior` | `#4f9dff` | Superior (blue) item labels and borders |
| Quality 4 (Epic) | Epic | `--quality-epic` / `text-quality-epic`, `border-quality-epic` | `#bd72fb` | Epic (purple) item labels and borders |
| Quality 5 (Legendary) | Legendary | `--quality-legendary` / `text-quality-legendary`, `border-quality-legendary` | `#eeca2a` | Legendary (gold) item labels and borders |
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
- When a pressed button disappears, `KeepFocus` moves to what now sits in its place, and a new page starts at its title. Nothing needs to be added per page, as long as the page has one `h1` inside `main`.
- Check 375px and 1280px wide, plus loading, empty and error states. Nothing scrolls sideways.
- Item icons go through `/api/icons/:filename`, never straight to another site.
- Never add made-up listings to a real database to make a page look full.

## Item tooltips

A build's gear is shown large only at the top of the home page (`components/builds/GearBoard.jsx`): worn pieces lit, needed ones dimmed with a dashed edge. Where a typical price is known, `components/items/PriceScale.jsx` marks the prices for sale against the usual range. Both repeat what the text says, so screen readers skip them. Where two parts of a page show the same thing, pointing at one picks it out in the other: a listing and its mark on the price line, a set's name and its pieces in the gear sheet. It works with the keyboard too and only adds to what the text says.

Pointing at item art with a mouse shows the item as the game does. Put `ref={tipFor(item)}` from `lib/itemTip.js` on new item art; `ItemSlot` and the listing art already do. The tooltip is hidden from screen readers and never appears on touch, so everything in it must also be on the page that the item links to. `tipFor(item, worn)` puts what the character wears now beside it.

## Background and color

A light from above and two layers of slow haze sit behind every page (`components/Backdrop.jsx`). They take the color in `--tint`: gold by default, the class color on builds and characters, and the quality color on item pages. Call `useTint("class-warden")` to set it for as long as a page shows something. A tint always means something; don't pick one for looks. Tests check text contrast in the brightest spot for every tint. People can stop the movement in Settings, and it stays still when their device asks for less motion. The texture is made by `docs/design/drifting-haze/haze.py`.

On a class's pages that class has its own effect in the background (`lib/classEffects.js`): embers for a Dragonknight, leaves for a Warden, dust in sunlight for a Templar, a quick cut for a Nightblade, distant lightning for a Sorcerer, smoke for a Necromancer and loose pages for an Arcanist. Each one comes from what the class does in the game. Keep them small, faint and far apart, never flash the screen, and don't add one to a page that isn't about a class. On wide screens the class's mark also stands large behind the gear (`ClassCrest` in `components/ClassEmblem.jsx`). Keep it faint enough to read over.

## On a phone beside the game

`components/builds/ShoppingTrip.jsx` shows the shopping list one trader at a time on the whole screen, and keeps the screen on. Its text and buttons are larger than elsewhere, because it is read from a distance and tapped without looking long. Keep it to what someone needs at that trader.

## Loading

Lists keep their old results, dimmed, while new ones load, so the page doesn't jump (`Results` in `components/Results.jsx`). The first load shows empty slots and lines (`PlaceholderRows`). Both wait a moment, so a fast answer doesn't flicker. Keep the status line saying what is loading. A part that arrives later than what is below it holds its space from the start (`is-waiting`), like the builds on the home page and the shopping list on a build page. Check this at 375 px on a slow connection.

The catalog has nine categories, also when the preview data has fewer. Up to 900 px wide they are one row that scrolls sideways.

## Motion

Motion answers something a person did, or shows a change: rows light up when pointed at, item art lifts in its slot, the price line draws itself, bought pieces are crossed off and go into their gear slot, and the total counts down. Item art that is pressed moves to where it opens, and back when a window closes (`lib/artFlight.js`). When the shopping list is regrouped, its rows slide to their new trader (`hooks/useRegroup.js`). It lives in `styles/motion.css`. Keep it under a second, never loop it, and never let it move the layout or delay a click. Only the background moves by itself. `index.css` turns all motion off for people whose device asks for less.
