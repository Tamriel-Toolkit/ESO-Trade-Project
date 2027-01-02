import { EMPTY_DRAFT, saveDraft } from '@/lib/buildDraft';

// Shopping choices kept in this browser, separately for each account.
const KEY = 'eso-shopping';
const LISTS_KEPT = 20;

function readAll() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
function save(all) {
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* Storage can be blocked. */ }
}
const owner = userId => String(userId ?? 'guest');
const listName = (buildId, characterId) => `${buildId}:${characterId || ''}`;

/** What is marked on a list. `mark` is "bought" or "skipped" for slots, and "gone" or "paid" for listings that were sold or bought. */
export function markedSlots(mark, userId, buildId, characterId) {
  const lists = readAll()[owner(userId)]?.[mark];
  const list = Array.isArray(lists) && lists.find(([name]) => name === listName(buildId, characterId));
  return new Set(Array.isArray(list?.[1]) ? list[1] : []);
}

export function saveMarkedSlots(mark, userId, buildId, characterId, slots) {
  const all = readAll();
  const mine = all[owner(userId)] || {};
  const name = listName(buildId, characterId);
  const others = (Array.isArray(mine[mark]) ? mine[mark] : []).filter(([key]) => key !== name);
  const lists = slots.size ? [[name, [...slots]], ...others].slice(0, LISTS_KEPT) : others;
  save({ ...all, [owner(userId)]: { ...mine, [mark]: lists } });
}

/** After a build is changed, drops the marks on the slots that got another piece, for every character. */
export function forgetMarks(userId, buildId, slotIds) {
  const all = readAll();
  const mine = { ...all[owner(userId)] };
  for (const mark of ['bought', 'skipped']) {
    if (!Array.isArray(mine[mark])) continue;
    mine[mark] = mine[mark].map(([name, slots]) => [name, name.startsWith(`${buildId}:`) ? slots.filter(id => !slotIds.includes(id)) : slots]).filter(([, slots]) => slots.length);
  }
  save({ ...all, [owner(userId)]: mine });
}

/** The build and character shopped for last, or undefined. */
export const lastShopping = userId => readAll()[owner(userId)]?.last;

export function saveLastShopping(userId, last) {
  const all = readAll();
  save({ ...all, [owner(userId)]: { ...all[owner(userId)], last } });
}

/** Remembers the cheapest price of a saved search today. Returns the last one from an earlier day as { day, price }, or null. */
export function notePrice(userId, searchId, price) {
  const all = readAll();
  const mine = all[owner(userId)] || {};
  const today = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
  const noted = mine.prices?.[searchId];
  const before = (noted?.day === today ? noted.before : noted && { day: noted.day, price: noted.price }) || null;
  save({ ...all, [owner(userId)]: { ...mine, prices: { ...mine.prices, [searchId]: { day: today, price, before } } } });
  return before;
}

/** Signing out leaves nothing about the account behind. */
export function forgetShopping(userId) {
  const { [owner(userId)]: _, ...others } = readAll();
  save(others);
  saveDraft(EMPTY_DRAFT);
}
