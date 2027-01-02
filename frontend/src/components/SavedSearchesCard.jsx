import { useId, useState } from "react";
import { Pin, Trash2, X } from "lucide-react";

export default function SavedSearchesCard({ mode, suggestedName = "", searches, isLoading, isMutating, error, onSave, onApply, onTogglePin, onDelete, onClose }) {
  const [name, setName] = useState(suggestedName.slice(0, 80));
  const id = useId();
  return <div className="market-saved">
    <div className="market-dialog-heading"><h2>{mode === "save" ? "Save this search" : "Saved searches"}</h2>
      {onClose && <button type="button" className="market-icon-button" aria-label="Close saved searches" onClick={onClose}><X size={19} /></button>}</div>
    {mode !== "list" && <form onSubmit={async event => { event.preventDefault(); if (await onSave(name.trim())) setName(""); }}>
      <label className="market-field" htmlFor={id}><span>Search name</span></label>
      <input id={id} className="market-input" value={name} onChange={event => setName(event.target.value)} onFocus={event => event.target.select()} maxLength={80} required />
      <button type="submit" className="market-secondary" disabled={isMutating || !name.trim()}>Save search</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {mode !== "save" && (isLoading ? <p role="status">Loading saved searches…</p> : searches.length ? <ul>
      {searches.map(search => {
        const f = search.filter_params || {};
        const market = [f.platform, f.server].filter(Boolean).join(" · ");
        const description = [market, f.search, f.category, f.subcategory, f.set, f.trait].filter(Boolean).join(" · ");
        return <li key={search.id}><button type="button" aria-label={`Apply ${search.name}`} onClick={() => onApply(search)}>
          <strong>{search.name}</strong><small>{description}</small></button>
          <button type="button" className="market-icon-button" disabled={isMutating} onClick={() => onTogglePin(search)}
            aria-label={`${search.is_pinned ? "Unpin" : "Pin"} ${search.name}`} aria-pressed={Boolean(search.is_pinned)}><Pin size={16} fill={search.is_pinned ? "currentColor" : "none"} /></button>
          <button type="button" className="market-icon-button" disabled={isMutating} aria-label={`Delete ${search.name}`} onClick={() => onDelete(search)}><Trash2 size={16} /></button></li>;
      })}
    </ul> : !error && <p>No saved searches yet.</p>)}
  </div>;
}
