import { useEffect, useRef, useState } from "react";

/** A search box that waits for a pause in typing before it searches. */
export function SearchField({ label, value, onSearch, delay = 350 }) {
  const [draft, setDraft] = useState(value);
  const search = useRef(onSearch);
  useEffect(() => { search.current = onSearch; }, [onSearch]);
  useEffect(() => { setDraft(value); }, [value]);
  useEffect(() => {
    if (draft === value) return;
    const timer = setTimeout(() => search.current(draft), delay);
    return () => clearTimeout(timer);
  }, [draft, value, delay]);
  return <label className="market-search-form market-field"><span>{label}</span>
    <input type="search" className="market-input" maxLength={160} value={draft} onChange={event => setDraft(event.target.value)} /></label>;
}
