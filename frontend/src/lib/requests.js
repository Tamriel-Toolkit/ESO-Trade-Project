import { cleanEsoText } from "@/lib/utils";

export const QUALITY = { 1: "Normal", 2: "Fine", 3: "Superior", 4: "Epic", 5: "Legendary" };
export const STATUS = { OPEN: "Open", IN_PROGRESS: "Claimed", COMPLETED: "Sent", FULFILLED: "Done", CANCELLED: "Cancelled", EXPIRED: "Expired" };
export const TYPE = { CRAFTING: "Crafting", WTB: "Buying" };

export const gold = value => `${Number(value || 0).toLocaleString()}g`;
export const totalOffer = request => (request.offered_gold_price || 0) * (request.quantity || 1);

const isGear = ({ category, request_type }) => request_type === "CRAFTING" || ["Weapons", "Apparel", "Armor", "Jewelry"].includes(category);

/** The details that set one request apart from another for the same item. */
export function requestSpecs(request) {
  return [
    QUALITY[request.quality || 1], request.set_name && `Set: ${cleanEsoText(request.set_name)}`,
    request.trait_name && request.trait_name !== "None" && `Trait: ${request.trait_name}`,
    request.style_name && `Style: ${request.style_name}`,
    // Materials and other goods are stored with a default level that means nothing.
    !isGear(request) ? "" : request.cp_req > 0 ? `CP ${request.cp_req}` : !request.level_req ? "" : request.level_req < 50 ? "Below level 50" : `Level ${request.level_req}`,
  ].filter(Boolean);
}

export function timeLeft(value) {
  const minutes = Math.floor((new Date(value) - Date.now()) / 60000);
  if (!value || Number.isNaN(minutes)) return "–";
  if (minutes < 0) return "Expired";
  if (minutes < 60) return `${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} hr left` : `${Math.floor(hours / 24)} days left`;
}
