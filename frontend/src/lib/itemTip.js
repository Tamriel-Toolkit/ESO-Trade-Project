// Which item each piece of art on the page shows. ItemTooltip looks items up here.
const items = new WeakMap();

/** Put this on item art as its ref: `<span ref={tipFor(item)}>`. Items without a name get no tooltip. */
export const tipFor = item => element => {
  if (element && item?.item_name) items.set(element, item);
  return () => { if (element) items.delete(element); };
};

/** The art under the pointer, also when a link lies over it. Art behind an open window doesn't count. */
export function artAt(x, y) {
  for (const element of document.elementsFromPoint?.(x, y) || []) {
    if (items.has(element)) return { element, item: items.get(element) };
    if (element.matches(".market-overlay, [role=listbox], header")) return null;
  }
  return null;
}
