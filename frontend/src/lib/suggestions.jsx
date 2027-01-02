import Gold from "@/components/Gold";
import { itemUrl, setUrl } from "@/lib/marketplaceFilters";

/** Suggested sets and items as links: what can be bought first. */
export function suggestionLinks(found, server) {
  const sets = buyable => found.sets.filter(set => Boolean(set.is_tradeable) === buyable)
    .map(set => ({ key: `set-${set.name}`, to: setUrl(set.name), name: set.name, icon: { item_icon: set.icon_url, quality: 5 }, note: buyable ? "Set" : "Set, can’t be bought" }));
  return [
    ...sets(true),
    ...found.items.map(item => ({ key: `item-${item.game_item_id}`, to: itemUrl({ game_item_id: item.game_item_id }, server), name: item.name, icon: { item_icon: item.icon_url, quality: item.quality },
      note: item.price ? <>from <Gold value={item.price} /></> : "None for sale" })),
    ...sets(false),
  ];
}
