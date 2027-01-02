import { useEffect, useState } from "react";
import { fetchBuildCosts } from "@/api/api";
import { useTheme } from "@/components/theme-provider";
import Gold from "@/components/Gold";

/**
 * What each build in a list costs now, by build ID. Empty until it is known, and when it can't be loaded.
 * With a character, only the pieces it still needs are counted.
 */
export function useBuildCosts(builds, characterId) {
  const { serverLocation } = useTheme();
  const server = serverLocation === "EU" ? "EU" : "NA"; // The build's own page starts with the same server.
  const ids = (builds || []).map(build => build.id).join(",");
  const key = `${ids}:${characterId || ""}:${server}`;
  const [state, setState] = useState({});
  useEffect(() => {
    if (!ids) return;
    let active = true;
    fetchBuildCosts(ids, { server, characterId }).then(result => { if (active) setState({ key, costs: result?.costs }); });
    return () => { active = false; };
  }, [ids, characterId, server, key]);
  return (state.key === key && state.costs) || {};
}

/** "12,300 for 7 of 12 pieces", so a low cost is never mistaken for the whole build. */
export function BuildCost({ cost, left = false }) {
  if (!cost.listed) return "No pieces for sale now";
  return <><b><Gold value={Math.round(cost.gold)} /></b> for {cost.listed} of {cost.needed} {cost.needed === 1 ? "piece" : "pieces"}{left && " left"}</>;
}
