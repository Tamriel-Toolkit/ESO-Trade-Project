import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchSearchSuggestions } from "@/api/api";
import { ItemSlot } from "@/components/builds/GearSheet";
import { suggestionLinks } from "@/lib/suggestions";
import "@/styles/item-search.css";

/** "Did you mean" for a search without results. `always` also lists names that do match. */
export default function ClosestNames({ words, server, always = false }) {
  const [found, setFound] = useState(null);
  useEffect(() => {
    let active = true;
    setFound(null);
    if (words.trim().length < 2) return;
    fetchSearchSuggestions(words.trim(), server).then(result => { if (active && result?.success) setFound(result); }).catch(() => {});
    return () => { active = false; };
  }, [words, server]);

  const links = found && (found.close || always) ? suggestionLinks(found, server).slice(0, 5) : [];
  if (!links.length) return null;
  return <section className="closest-names" aria-labelledby="closest-names">
    <h3 id="closest-names">Did you mean</h3>
    <ul>{links.map(({ key, to, name, icon, note }) => <li key={key}><ItemSlot item={icon} size="small" /><Link to={to}>{name}</Link><small>{note}</small></li>)}</ul>
  </section>;
}
