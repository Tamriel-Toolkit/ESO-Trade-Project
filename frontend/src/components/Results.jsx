import { useState } from "react";

/** The latest value that wasn't empty, so old results can stay up while new ones load. */
export function useLast(value) {
  const [last, setLast] = useState(value);
  if (value && value !== last) setLast(value);
  return value || last;
}

/** A list of results. While `loading`, the old ones are dimmed and can't be used. */
export function Results({ loading, children }) {
  return <div className="results" aria-busy={loading} inert={loading}>{children}</div>;
}

/** Empty item slots and lines, for the first time a list loads. */
export function PlaceholderRows({ count = 8 }) {
  return <ul className="placeholder-rows" aria-hidden="true">
    {Array.from({ length: count }, (_, index) => <li key={index}><i /><b /><b /></li>)}
  </ul>;
}

/** Goes back to the top of the list after turning a page from below it. */
export function showListTop(event) {
  event.currentTarget.closest("main")?.querySelector(".market-bar")?.scrollIntoView?.();
}
