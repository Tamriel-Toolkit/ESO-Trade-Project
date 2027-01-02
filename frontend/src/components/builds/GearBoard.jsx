import { Link } from "react-router-dom";
import { ItemSlot } from "./GearSheet";
import "@/styles/build-page.css";

// Armor fills the first row. Jewelry starts the second, and weapons end it.
const ROWS = [[0, 3, 2, 16, 6, 7, 8], [1, 9, 10, 11], [4, 5, 12, 20, 13, 21]];
const COLUMNS = 7;

/** A build's gear as a board of large slots that opens the build. `pieces` is null while they load. A piece's status says whether it is worn. */
export function GearBoard({ to, title, pieces, children }) {
  const [armor, jewelry, weapons] = ROWS.map(ids => ids.map(id => pieces?.find(piece => piece.slot_id === id)).filter(Boolean));
  return <Link className="gear-board" to={to}>
    <span className="gear-board-title">{title}</span>
    <span className="gear-board-slots" aria-hidden="true">{[...armor, ...jewelry, ...weapons].map((piece, order) =>
      <span key={piece.slot_id} className={piece.status && `is-${piece.status}`} style={{ "--order": order, gridColumn: weapons.includes(piece) ? COLUMNS + 1 - weapons.length + weapons.indexOf(piece) : piece === jewelry[0] ? 1 : undefined }}>
        <ItemSlot item={piece} /></span>)}</span>
    <span className="gear-board-cost"><span>{children}</span> <span>Shopping list</span></span>
  </Link>;
}
