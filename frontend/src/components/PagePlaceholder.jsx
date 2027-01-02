import { ItemSlot } from "@/components/builds/GearSheet";
import "@/styles/build-page.css";
import "@/styles/item-page.css";
import "@/styles/requests-builds.css";

const lines = count => <span className="placeholder-lines">{Array.from({ length: count }, (_, index) => <b key={index} />)}</span>;
const list = (count, row, className) => <ul>{Array.from({ length: count }, (_, index) => <li key={index} className={className}>{row}</li>)}</ul>;
// Headings a page always has are shown at once.
const SHAPES = {
  gear: () => <div className="build-columns">
    <div className="shopping">{lines(6)}</div>
    <div><h2>Gear</h2>
      <div className="gear-sheet">{[["Armor", 7], ["Jewelry", 3], ["Weapons", 2]].map(([title, count]) => <div key={title} className={`gear-group is-${title.toLowerCase()}`}>
        <h3>{title}</h3>{list(count, <><ItemSlot />{lines(2)}</>, "gear-piece is-empty")}</div>)}</div></div>
  </div>,
  item: () => <div className="item-columns">
    <div className="item-card"><ItemSlot size="large" />{lines(5)}</div>
    <div className="item-prices"><h2>Price</h2>{lines(5)}</div>
  </div>,
  request: () => <div className="request-card is-page">
    <div className="request-main">
      <div className="request-item"><span className="market-art" />{lines(2)}</div>
      <ol className="request-steps">{Array.from({ length: 4 }, (_, index) => <li key={index} />)}</ol>
      {lines(2)}</div>
    <div className="request-offer">{lines(2)}</div>
  </div>,
  set: () => <div className="set-pieces"><section style={{ "--count": 7 }}>{list(7, <ItemSlot size="tile" />)}</section></div>,
};

// Where the message sits: over the coming title, or only read out where the shape takes the whole page.
const STATUS = { gear: "placeholder-heading", set: "placeholder-heading", request: "sr-only" };

/** What a page will look like, with empty slots, while it loads for the first time. */
export default function PagePlaceholder({ shape, children }) {
  return <>
    <p role="status" className={STATUS[shape]}>{children}</p>
    <div className="placeholder-page" aria-hidden="true">{SHAPES[shape]()}</div>
  </>;
}
