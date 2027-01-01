const ORDER = [0, 3, 2, 16, 6, 7, 8, 1, 9, 10, 11, 4, 5, 12, 20, 13, 21];
const LABEL = { matched: "worn", trait_mismatch: "wrong trait", missing: "needed" };

/** One mark per piece, filled when it is worn. Takes the compared pieces, or only how many there are. */
export function PieceCount({ pieces, worn, total }) {
  const marks = pieces
    ? [...pieces].sort((a, b) => ORDER.indexOf(a.slot_id) - ORDER.indexOf(b.slot_id)).map(piece => ({ key: piece.slot_id, status: piece.status, title: `${piece.slot_name}: ${LABEL[piece.status]}` }))
    : Array.from({ length: total }, (_, index) => ({ key: index, status: index < worn ? "matched" : "missing" }));
  return <span className="piece-count" aria-hidden="true">{marks.map(({ key, status, title }) => <i key={key} className={`is-${status}`} title={title} />)}</span>;
}
