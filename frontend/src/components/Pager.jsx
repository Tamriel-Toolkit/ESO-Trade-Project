export function Pager({ label, page, pages, onPage }) {
  if (pages <= 1) return null;
  return <nav className="market-pager" aria-label={label}>
    <button disabled={page <= 1} aria-label="Previous page" onClick={() => onPage(page - 1)}>Previous</button>
    <span>Page {page} of {pages}</span>
    <button disabled={page >= pages} aria-label="Next page" onClick={() => onPage(page + 1)}>Next</button>
  </nav>;
}
