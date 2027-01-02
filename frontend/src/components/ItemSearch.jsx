import { useEffect, useId, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { fetchSearchSuggestions } from "@/api/api";
import { ItemSlot } from "@/components/builds/GearSheet";
import Gold from "@/components/Gold";
import { itemUrl, setUrl } from "@/lib/marketplaceFilters";
import "@/styles/item-search.css";

const NONE = { sets: [], items: [] };

/** The item search box. Suggests sets and items while typing. It sits inside a form, which still searches on Enter. */
export default function ItemSearch({ id, value, onChange, server, suggest = true, className = "", ...input }) {
  const listId = useId();
  const navigate = useNavigate();
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState(NONE);
  const [active, setActive] = useState(-1);
  const words = typed.trim();

  useEffect(() => {
    setActive(-1);
    if (!suggest || words.length < 2) { setFound(NONE); return; }
    // A slow answer to an earlier word must not replace a newer one.
    let current = true;
    const timer = setTimeout(() => fetchSearchSuggestions(words, server).then(result => {
      if (current) setFound(result?.success ? result : NONE);
    }).catch(() => { if (current) setFound(NONE); }), 150);
    return () => { current = false; clearTimeout(timer); };
  }, [words, server, suggest]);

  const sets = buyable => found.sets.filter(set => Boolean(set.is_tradeable) === buyable)
    .map(set => ({ key: `set-${set.name}`, to: setUrl(set.name), name: set.name, icon: { item_icon: set.icon_url, quality: 5 }, note: buyable ? "Set" : "Set, can’t be bought" }));
  const options = [
    ...sets(true),
    ...found.items.map(item => ({ key: `item-${item.game_item_id}`, to: itemUrl({ game_item_id: item.game_item_id }, server), name: item.name, icon: { item_icon: item.icon_url, quality: item.quality },
      note: item.price ? <>from <Gold value={item.price} /></> : "None for sale" })),
    ...sets(false),
  ];
  const open = words.length > 1 && options.length > 0;
  const close = () => setTyped("");

  const keys = event => {
    if (!open) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      // One step past either end is the text box itself.
      const places = options.length + 1;
      setActive((active + 1 + (event.key === "ArrowDown" ? 1 : places - 1)) % places - 1);
    } else if (event.key === "Escape") { event.preventDefault(); close(); }
    else if (event.key === "Enter" && active >= 0) { event.preventDefault(); close(); navigate(options[active].to); }
    else if (event.key === "Enter") close();
  };

  return <div className={`market-search-line item-search ${className}`}>
    <input {...input} id={id} type="search" maxLength={160} autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={listId}
      aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined} value={value} onKeyDown={keys} onBlur={close}
      onChange={event => { onChange(event.target.value); setTyped(event.target.value); }} />
    <button type="submit">Search</button>
    {/* Keeps the cursor in the box, so a click lands before the list closes. */}
    <div id={listId} role="listbox" aria-label="Suggestions" hidden={!open} onMouseDown={event => event.preventDefault()}>
      {open && options.map(({ key, to, name, icon, note }, index) => <Link key={key} id={`${listId}-${index}`} role="option" aria-selected={index === active} tabIndex={-1} to={to}
        onClick={close} onMouseMove={() => setActive(index)}>
        <ItemSlot item={icon} size="small" /><span>{name}</span><small>{note}</small></Link>)}
    </div>
    <span role="status" className="sr-only">{open ? `${options.length} ${options.length === 1 ? "suggestion" : "suggestions"}` : ""}</span>
  </div>;
}
