import { ItemSlot } from "./GearSheet";

const ORDER = [0, 3, 2, 16, 6, 7, 8, 1, 9, 10, 11, 4, 5, 12, 20, 13, 21];
const LABEL = { matched: "worn", trait_mismatch: "wrong trait", missing: "needed" };

const inOrder = pieces => [...pieces].sort((a, b) => ORDER.indexOf(a.slot_id) - ORDER.indexOf(b.slot_id));

/** A build's gear as one line of item art. */
export function GearStrip({ pieces }) {
  if (!pieces?.length) return null;
  return <span className="gear-strip" aria-hidden="true">{inOrder(pieces).map(piece => <ItemSlot key={piece.slot_id} item={piece} size="strip" />)}</span>;
}

/** One mark per piece, filled when it is worn. Takes the compared pieces, or only how many there are. */
export function PieceCount({ pieces, worn, total }) {
  const marks = pieces
    ? inOrder(pieces).map(piece => ({ key: piece.slot_id, status: piece.status, title: `${piece.slot_name}: ${LABEL[piece.status]}` }))
    : Array.from({ length: total }, (_, index) => ({ key: index, status: index < worn ? "matched" : "missing" }));
  return <span className="piece-count" aria-hidden="true">{marks.map(({ key, status, title }) => <i key={key} className={`is-${status}`} title={title} />)}</span>;
}
