// Guild traders change hands every Tuesday: at 14:00 UTC in Europe and 19:00 UTC in North America.
const HOUR = { EU: 14, NA: 19 };
const DAY = 86400000;
const WEEK = 7 * DAY;

/** When traders last changed hands, as milliseconds. */
export function lastChange(server, now = Date.now()) {
  const first = Date.UTC(2024, 0, 2, HOUR[server] ?? HOUR.NA); // A Tuesday.
  return first + Math.floor((now - first) / WEEK) * WEEK;
}

/** Whether a listing was seen before the last change, so its guild may have another trader by now. */
export const mayHaveMoved = (seen, server, now = Date.now()) => Boolean(seen) && seen < lastChange(server, now);

/** The next change as "today at 2:00 PM" or "tomorrow at 2:00 PM", or nothing when it is more than a day away. */
export function changeSoon(server, now = Date.now()) {
  const next = new Date(lastChange(server, now) + WEEK);
  if (next - now > DAY) return "";
  const time = new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(next);
  return `${next.toDateString() === new Date(now).toDateString() ? "today" : "tomorrow"} at ${time}`;
}
