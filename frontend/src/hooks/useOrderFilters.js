import { useSearchParams } from "react-router-dom";

// Keep the selected server, filters and page in the URL so opening an order or
// returning from sign-in preserves the same set of results.
export function useOrderFilters(options) {
  const [params, setParams] = useSearchParams();
  const filters = {};
  for (const [key, choices] of Object.entries(options)) {
    const value = params.get(key);
    filters[key] = choices.includes(value) ? value : choices[0];
  }
  const rawPage = params.get("page");
  const page = Number(rawPage);
  filters.page = /^\d+$/.test(rawPage || "") && Number.isSafeInteger(page) && page > 0 && Number.isSafeInteger((page - 1) * 12) ? page : 1;
  filters.search = params.get("search") || "";

  function update(changes) {
    const next = new URLSearchParams(params);
    if (!Object.hasOwn(changes, "page")) next.delete("page");
    for (const [key, value] of Object.entries(changes)) {
      if (value === "" || value === options[key]?.[0] || (key === "page" && value === 1)) next.delete(key);
      else next.set(key, String(value));
    }
    if (next.toString() !== params.toString()) setParams(next, { replace: Object.hasOwn(changes, "search") });
  }
  return [filters, update];
}
