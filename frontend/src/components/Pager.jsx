import { showListTop } from "@/components/Results";

export function Pager({ label, page, pages, onPage }) {
  if (pages <= 1) return null;
  return <nav className="market-pager" aria-label={label}>
    <button disabled={page <= 1} aria-label="Previous page" onClick={event => { onPage(page - 1); showListTop(event); }}>Previous</button>
    <span>Page {page} of {pages}</span>
    <button disabled={page >= pages} aria-label="Next page" onClick={event => { onPage(page + 1); showListTop(event); }}>Next</button>
  </nav>;
}
