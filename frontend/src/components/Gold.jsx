const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export function Coin({ size = 14 }) {
  return <svg className="coin" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="7.5" fill="var(--coin-edge)" />
    <circle cx="8" cy="8" r="6" fill="var(--coin)" />
    <path d="M8 3.6 11 8l-3 4.4L5 8z" fill="var(--coin-edge)" />
    <path d="M8 5.6 9.6 8 8 10.4 6.4 8z" fill="var(--coin)" />
  </svg>;
}

/** A price with a coin. Screen readers and copied text get "744g". */
export default function Gold({ value }) {
  if (value == null || !Number.isFinite(Number(value))) return "Unknown";
  return <span className="gold">{number.format(value)}<span className="sr-only">g</span><Coin /></span>;
}
