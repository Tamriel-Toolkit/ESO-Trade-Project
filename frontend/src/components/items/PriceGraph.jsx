import { useEffect, useRef, useState } from "react";
import Gold from "@/components/Gold";
import { LINES, dayRuns, priceTicks } from "@/lib/priceGraph";

const HEIGHT = 260;
const PAD = { top: 12, right: 14, bottom: 28, left: 58 };
const short = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const full = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const plain = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
// Fractions only matter for cheap materials.
const whole = value => (value >= 100 ? Math.round(value) : value);
const listings = count => `${count.toLocaleString()} ${count === 1 ? "listing" : "listings"}`;

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(720);
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width) setWidth(Math.round(entry.contentRect.width)); });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function Plot({ days, lines, active, onActive }) {
  const [ref, width] = useWidth();
  const first = Date.parse(days[0].date);
  const span = Date.parse(days.at(-1).date) - first;
  const ticks = priceTicks(days, lines);
  const [low, high] = [ticks[0], ticks.at(-1)];
  const x = index => PAD.left + (Date.parse(days[index].date) - first) / span * (width - PAD.left - PAD.right);
  const y = value => HEIGHT - PAD.bottom - (value - low) / (high - low) * (HEIGHT - PAD.top - PAD.bottom);
  const runs = dayRuns(days);
  const label = high >= 10000 ? compact : plain;
  const dates = Array.from({ length: width < 480 ? 3 : 5 }, (_, index) => index / (width < 480 ? 2 : 4));
  const day = days[active];

  function point(event) {
    const position = event.clientX - event.currentTarget.getBoundingClientRect().left;
    let nearest = 0;
    days.forEach((_, index) => { if (Math.abs(x(index) - position) < Math.abs(x(nearest) - position)) nearest = index; });
    onActive(nearest);
  }
  function move(event) {
    const next = { ArrowLeft: active - 1, ArrowRight: active + 1, Home: 0, End: days.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onActive(Math.max(0, Math.min(days.length - 1, next)));
  }

  return <div ref={ref} className="price-plot" role="slider" tabIndex={0} aria-label="Day" aria-valuemin={1} aria-valuemax={days.length} aria-valuenow={active + 1}
    aria-valuetext={`${full.format(new Date(day.date))}: ${lines.map(line => `${LINES[line].toLowerCase()} ${plain.format(whole(day[line]))}g`).join(", ")}, ${listings(day.listings)}`}
    onKeyDown={move} onPointerMove={point} onPointerDown={point}>
    <svg width={width} height={HEIGHT} aria-hidden="true">
      {ticks.map(tick => <g key={tick}><line className="price-grid" x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} />
        <text x={PAD.left - 9} y={y(tick)} dy="0.32em" textAnchor="end">{label.format(tick)}</text></g>)}
      {dates.map(part => <text key={part} x={PAD.left + part * (width - PAD.left - PAD.right)} y={HEIGHT - 7}
        textAnchor={part === 0 ? "start" : part === 1 ? "end" : "middle"}>{short.format(new Date(first + part * span))}</text>)}
      <line className="price-cursor" x1={x(active)} x2={x(active)} y1={PAD.top} y2={HEIGHT - PAD.bottom} />
      {lines.map(line => <g key={line} className={`price-line is-${line}`} data-line={line}>
        {runs.slice(1).map((run, index) => <path key={`gap-${run[0]}`} className="price-gap" d={[runs[index].at(-1), run[0]].map((place, end) => `${end ? "L" : "M"}${x(place).toFixed(1)} ${y(days[place][line]).toFixed(1)}`).join("")} />)}
        {runs.map(run => (run.length > 1
          ? <path key={run[0]} d={run.map((index, place) => `${place ? "L" : "M"}${x(index).toFixed(1)} ${y(days[index][line]).toFixed(1)}`).join("")} />
          : <circle key={run[0]} cx={x(run[0])} cy={y(days[run[0]][line])} r="3" />))}
        <circle className="price-dot" cx={x(active)} cy={y(day[line])} r="5" />
      </g>)}
    </svg>
  </div>;
}

/** Asking prices per day. `days` come from the server oldest first; `lines` are the ones switched on. */
export function PriceGraph({ days, ignored, lines, onLines }) {
  const [active, setActive] = useState(days.length - 1);
  if (days.length < 2) return <p className="market-detail-note">{days.length ? "Seen on one day so far. The graph starts once there is a second day." : "No prices seen yet."}</p>;
  const day = days[Math.min(active, days.length - 1)];
  const toggle = line => onLines(lines.includes(line) ? lines.filter(key => key !== line) : [...lines, line]);
  return <div className="price-graph">
    <div className="price-switches" role="group" aria-label="Lines">{Object.entries(LINES).map(([line, title]) =>
      <button key={line} type="button" role="switch" aria-checked={lines.includes(line)} className={`is-${line}`} onClick={() => toggle(line)}><i aria-hidden="true" />{title}</button>)}</div>
    {lines.length > 0 ? <>
      <p className="price-readout" aria-hidden="true"><b>{full.format(new Date(day.date))}</b>
        {Object.keys(LINES).filter(line => lines.includes(line)).map(line => <span key={line} className={`is-${line}`}><i /><Gold value={whole(day[line])} /> {LINES[line].toLowerCase()}</span>)}
        <span>{listings(day.listings)}</span></p>
      <Plot days={days} lines={lines} active={Math.min(active, days.length - 1)} onActive={setActive} />
    </> : <p className="price-empty">Switch on a line to see prices.</p>}
    <p className="market-detail-note">Asking prices for one item, not sales.{dayRuns(days).length > 1 && " Dotted lines cross days without listings."}
      {ignored > 0 && ` ${listings(ignored)} left out for being more than 4 times above or below the typical price.`}</p>
    <details className="price-numbers"><summary>Show the numbers</summary>
      <div tabIndex={0} role="region" aria-label="Prices by day"><table><thead><tr><th scope="col">Day</th>{Object.values(LINES).map(title => <th key={title} scope="col">{title}</th>)}<th scope="col">Listings</th></tr></thead>
        <tbody>{[...days].reverse().map(row => <tr key={row.date}><th scope="row">{full.format(new Date(row.date))}</th>
          {Object.keys(LINES).map(line => <td key={line}>{plain.format(whole(row[line]))}</td>)}<td>{row.listings}</td></tr>)}</tbody></table></div>
    </details>
  </div>;
}
