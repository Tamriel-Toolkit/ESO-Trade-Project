import { useEffect, useState } from "react";
import { fetchBuildDeals } from "@/api/api";
import { lastShopping, markedSlots } from "@/lib/shoppingMemory";

/** Listings with a piece that is still to buy for the build and character shopped for last: { name, build, url, ids }, or null. */
export function useNeeded(userId, server) {
  const [needed, setNeeded] = useState(null);
  useEffect(() => {
    setNeeded(null);
    const { build, character } = (userId && lastShopping(userId)) || {};
    if (!build || !character) return;
    let active = true;
    fetchBuildDeals(build.id, { server, characterId: character.id }).then(result => {
      if (!active || !result?.success) return;
      const done = new Set(["bought", "skipped"].flatMap(mark => [...markedSlots(mark, userId, build.id, character.id)]));
      const sold = markedSlots("gone", userId, build.id, character.id);
      const ids = new Set(result.deals_by_slot.filter(slot => !done.has(slot.slot_id)).flatMap(slot => slot.listings.filter(({ id, trait_matches }) => trait_matches && !sold.has(id)).map(({ id }) => id)));
      if (ids.size) setNeeded({ name: character.name, build: build.title, url: `/builds/${build.id}?character=${character.id}`, ids });
    }).catch(() => {});
    return () => { active = false; };
  }, [userId, server]);
  return needed;
}
