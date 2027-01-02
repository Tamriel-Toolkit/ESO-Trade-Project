import { useState } from "react";
import { useNavigate } from "react-router-dom";
import ClosestNames from "@/components/ClosestNames";
import ItemSearch from "@/components/ItemSearch";
import { useTheme } from "@/components/theme-provider";
import "@/styles/marketplace.css";

/** For an address that leads nowhere: says so, and offers the item search. */
export default function Missing({ title, text, words = "" }) {
  const { serverLocation, platform } = useTheme();
  const navigate = useNavigate();
  const [query, setQuery] = useState(words);
  function search(event) {
    event.preventDefault();
    navigate(`/marketplace${query.trim() ? `?${new URLSearchParams({ server: serverLocation, platform, search: query.trim() })}` : ""}`);
  }
  return <div role="alert" className="market-message is-missing">
    <h1>{title}</h1>
    {text && <p>{text}</p>}
    <form role="search" onSubmit={search}>
      <ItemSearch id="missing-item" aria-label="Item or set name" placeholder="Item or set name" value={query} onChange={setQuery} server={serverLocation} />
    </form>
    {words && <ClosestNames words={words} server={serverLocation} always />}
  </div>;
}
