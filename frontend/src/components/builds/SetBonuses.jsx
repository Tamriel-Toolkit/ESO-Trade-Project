import { Link } from "react-router-dom";
import { buildSets, marks, parseBonus } from "@/lib/gear";
import { setUrl } from "@/lib/marketplaceFilters";
import { renderEsoFormattedText } from "@/lib/utils";

/** One line for what comes next: how many more pieces, and what they give. */
function nextBonus(bonuses, now) {
  const next = bonuses.find(({ pieces, perfected }) => pieces > now && !perfected);
  return next && <p><b>{next.pieces - now} more:</b> {renderEsoFormattedText(next.gives)}</p>;
}

/** A build's sets with a mark per piece, and the bonuses they give. `has` are the slots already filled, or null to only list the sets. */
export function SetBonuses({ items, sets = [], has, onMark }) {
  const filled = new Map((has ? buildSets(items.filter(item => has.has(item.slot_id))) : []).map(set => [set.name, set.count]));
  // The game's list doesn't say whether worn pieces are perfected, so those bonuses are never called active.
  return <ul className="set-bonuses">{buildSets(items).map(({ name, count, note }) => {
    const now = Math.min(filled.get(name) || 0, count);
    const bonuses = (sets.find(set => set.name === name)?.bonuses || []).map(parseBonus).filter(bonus => bonus && bonus.pieces <= count);
    return <li key={name} className={now === count ? "is-complete" : undefined} {...marks(name, onMark)}>
      <details>
        <summary>
          <span className="set-bonus-name">{name}</span>
          <span className="set-bonus-count">{has ? `${now} of ${count}` : `${count} ${count === 1 ? "piece" : "pieces"}`}{note && `, ${note}`}</span>
          <span className="set-pips" aria-hidden="true">{Array.from({ length: count }, (_, index) => <i key={index} className={index < now ? "is-on" : undefined} style={{ "--order": index }} />)}</span>
        </summary>
        <ol>{bonuses.map(({ pieces, perfected, gives }, index) => <li key={index} className={pieces <= now && !perfected ? "is-on" : undefined}>
          <b>{pieces}<span className="sr-only">{` ${pieces === 1 ? "piece" : "pieces"}${has ? (perfected ? "" : pieces <= now ? ", active" : ", not active yet") : ""}: `}</span></b>
          <p>{perfected && <small>Perfected </small>}{renderEsoFormattedText(gives)}</p></li>)}</ol>
        <Link className="market-link" to={setUrl(name)}>Every piece of this set</Link>
      </details>
      {has && nextBonus(bonuses, now)}
    </li>;
  })}</ul>;
}
