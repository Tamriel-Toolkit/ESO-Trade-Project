import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import { utcDate } from "@/lib/characters";
import { researchMarketplaceUrl } from "@/lib/marketplaceFilters";
import { gold, timeLeft } from "@/lib/requests";
import { countTraits, groupLines, lineArt, shortGold, shortTime } from "@/lib/research";
import { traitEffect } from "@/lib/traits";
import { getEsoIconUrl } from "@/lib/utils";

function Cell({ craft, line, trait, match, server }) {
  const name = `${line}, ${trait.trait_name}`;
  if (trait.research_status === "COMPLETED") return <td className="is-known"><span title={`${name}: known`}><Check size={17} aria-hidden="true" /><span className="sr-only">Known</span></span></td>;
  if (trait.research_status === "RESEARCHING") {
    const ends = utcDate(trait.completes_at);
    const time = !ends ? "" : ends < Date.now() ? "finished" : timeLeft(ends);
    return <td className="is-active"><span title={`${name}: researching${time && `, ${time}`}`}><span aria-hidden="true">{ends ? shortTime(ends) : "…"}</span><span className="sr-only">Researching{time && `, ${time}`}</span></span></td>;
  }
  const price = match?.cheapest_listing?.price;
  const label = `${name}: not known, ${price ? `from ${gold(price)}` : "none for sale"}`;
  return <td className={price ? "is-sold" : ""}>{price ? <Link to={researchMarketplaceUrl(craft, line, trait.trait_name, server)} title={label} aria-label={label}>{shortGold(price)}</Link>
    : <span title={label}><span aria-hidden="true">·</span><span className="sr-only">Not known, none for sale</span></span>}</td>;
}

/** Items across the top and traits down the side, like research in the game. */
export default function ResearchGrid({ craft, title, lines, matches, server }) {
  return <>
    <ul className="research-key" aria-label="What the marks mean">
      <li><span className="is-known"><Check size={15} aria-hidden="true" /></span>Known</li><li><span className="is-active">30h</span>Researching, time left</li>
      <li><span className="is-sold">1.6k</span>Cheapest item to research</li><li><span>·</span>None for sale</li></ul>
    <div className="research-groups" role="region" aria-label={`${title} research`}>
      {groupLines(craft, lines).map(([group, items]) => <table key={group} className="research-grid" style={{ "--lines": items.length }}>
        <caption>{group}<small>{countTraits(items, "COMPLETED")} of {items.length * items[0].traits.length} known</small></caption>
        <thead><tr><td />{items.map(({ equipment_type: line, traits }) => <th key={line} scope="col">
          {lineArt(line) && <img src={getEsoIconUrl(lineArt(line))} alt="" width="40" height="40" onError={event => { event.currentTarget.hidden = true; }} />}
          <span>{line}</span><small>{countTraits([{ traits }], "COMPLETED")}/{traits.length}</small></th>)}</tr></thead>
        <tbody>{items[0].traits.map(({ trait_id, trait_name }, row) => <tr key={trait_id} style={{ "--row": row }}>
          <th scope="row" title={traitEffect(trait_name)}>{trait_name}</th>
          {items.map(({ equipment_type: line, traits }) => {
            // Lines can list the same traits in a different order, so cells are found by trait.
            const trait = traits.find(other => other.trait_id === trait_id);
            return trait ? <Cell key={line} craft={craft} line={line} trait={trait} match={matches[`${line}/${trait_id}`]} server={server} /> : <td key={line}>–</td>;
          })}</tr>)}</tbody>
      </table>)}
    </div>
    <details className="market-extra"><summary>What each trait does</summary>
      <dl className="trait-effects">{[...new Set(lines.flatMap(line => line.traits.map(trait => trait.trait_name)))].map(name => <div key={name}><dt>{name}</dt><dd>{traitEffect(name)}</dd></div>)}</dl></details>
  </>;
}
