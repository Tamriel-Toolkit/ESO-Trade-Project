import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { X, Shield, CheckCircle2, RefreshCw, ExternalLink, ShoppingCart, AlertTriangle, Check, Search, Trash2 } from "lucide-react";
import { fetchBuildById, fetchBuildGearDiff, fetchBuildDeals, fetchCharacters, deleteBuild } from "@/api/api";
import { useAuth } from "@/context/AuthContext";
import { GearList } from "@/components/character/GearList";
import { getEsoIconUrl } from "@/lib/utils";
import Gold from "@/components/Gold";
import { ReportButton } from "@/components/ReportButton";
import { EsoTooltip } from "@/components/ui/tooltip";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { buildMarketplaceUrl } from '@/lib/marketplaceFilters';
import "@/styles/requests-builds.css";

const SLOT_ORDER = [0, 3, 2, 16, 6, 7, 8, 1, 9, 10, 11, 4, 5, 12, 20, 13, 21];

export function BuildDetailModal({ buildId, initialTab = "gear", onClose, onBuildDeleted }) {
    const dialogRef = useDialogFocus(Boolean(buildId), onClose);
    const navigate = useNavigate();
    const { user } = useAuth();
    const [loading, setLoading] = useState(true);
    const [build, setBuild] = useState(null);
    const [attempt, setAttempt] = useState(0);
    const [deleting, setDeleting] = useState(false);
    const [activeTab, setActiveTab] = useState(initialTab === "deals" ? "diff" : initialTab); // "gear", "diff"
    const [characters, setCharacters] = useState([]);
    const [selectedCharId, setSelectedCharId] = useState("");
    const [diffData, setDiffData] = useState(null);
    const [diffLoading, setDiffLoading] = useState(false);
    const [dealsData, setDealsData] = useState(null);
    const [dealsLoading, setDealsLoading] = useState(false);
    const [server, setServer] = useState("NA");
    const [copiedZone, setCopiedZone] = useState(null);

    // Initial Load
    useEffect(() => {
        if (!buildId) return;
        let active = true;
        setBuild(null);
        setLoading(true);
        Promise.all([
            fetchBuildById(buildId),
            user ? fetchCharacters() : Promise.resolve(null)
        ]).then(([buildRes, charRes]) => {
            if (!active) return;
            if (buildRes && buildRes.success) {
                setBuild(buildRes.build);
            }
            if (charRes && charRes.characters && charRes.characters.length > 0) {
                setCharacters(charRes.characters);
                setSelectedCharId(charRes.characters[0].id);
            }
            setLoading(false);
        }).catch(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [buildId, user?.id, attempt]);

    const slots = useMemo(() => [...(build?.items || [])]
        .sort((a, b) => SLOT_ORDER.indexOf(a.slot_id) - SLOT_ORDER.indexOf(b.slot_id))
        .map(item => ({ slot: `slot-${item.slot_id}`, name: item.slot_name, item: { ...item, item_icon: item.item_icon || item.icon_url } })), [build]);
    const buyable = build?.items?.filter(item => item.is_tradeable).length || 0;

    // Fetch Diff and Deals together when on comparison tab or character changes
    useEffect(() => {
        if (!buildId || !selectedCharId || activeTab !== "diff") return;
        setDiffLoading(true);
        setDealsLoading(true);

        Promise.all([
            fetchBuildGearDiff(buildId, selectedCharId),
            fetchBuildDeals(buildId, { server, characterId: selectedCharId || undefined })
        ]).then(([diffRes, dealsRes]) => {
            if (diffRes && diffRes.success) {
                setDiffData(diffRes);
            }
            if (dealsRes && dealsRes.success) {
                setDealsData(dealsRes);
            }
            setDiffLoading(false);
            setDealsLoading(false);
        }).catch(() => {
            setDiffLoading(false);
            setDealsLoading(false);
        });
    }, [buildId, selectedCharId, activeTab, server]);

    // Escape handling, nested focus containment, and restoration use the shared dialog hook.

    const handleCopyZoneCommand = (zone, listings) => {
        const itemNames = listings.map(l => l.item_name).slice(0, 3).join(", ");
        const text = `/say [ESO Marketplace] Shopping at ${zone}: Looking for ${itemNames}`;
        navigator.clipboard.writeText(text);
        setCopiedZone(zone);
        setTimeout(() => setCopiedZone(null), 2500);
    };

    const handleSearchMarketplace = (targetItem, setName) => {
        // Set identity and equipment metadata constrain the search, not item-name guesses.
        const item = typeof targetItem === 'object' && targetItem ? targetItem : { item_name: targetItem };
        navigate(buildMarketplaceUrl({ ...item, set_name: item.set_name || setName }, server));
        onClose();
    };

    const handleDelete = async () => {
        if (!window.confirm(`Permanently delete "${build?.title || 'this custom build'}"?`)) return;
        setDeleting(true);
        const res = await deleteBuild(buildId);
        if (res && res.success) {
            if (onBuildDeleted) onBuildDeleted(buildId);
            onClose();
        } else {
            alert(res?.error || "Couldn’t delete the build.");
            setDeleting(false);
        }
    };

    if (!buildId) return null;

    return (
        <div 
            className="exchange-modal-backdrop"
        >
            <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={build?.title ? `${build.title} build details` : "Build details"} className="exchange-modal rb-modal rb-build-modal">
                {/* Modal Header */}
                <div className="exchange-modal-heading">
                    <div>
                        <h2 className="text-xl sm:text-2xl font-bold text-foreground">
                            {build ? build.title : loading ? "Loading build…" : "Build unavailable"}
                        </h2>
                        {build && (
                            <p className="text-sm text-muted-foreground mt-0.5">
                                {[build.class === "All" ? "Any class" : build.class, build.role, build.is_curated ? "Example" : build.author && `By ${build.author}`].filter(Boolean).join(", ")}
                                {build.source_url && (
                                    <a href={build.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 ml-2 text-primary underline">
                                        Guide <ExternalLink className="size-3" />
                                    </a>
                                )}
                            </p>
                        )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {Boolean(user && build && !build.is_curated && (build.user_id === user.id || user.role === "admin")) && (
                            <EsoTooltip content="Delete this build" side="bottom">
                                <button
                                    onClick={handleDelete}
                                    disabled={deleting}
                                    className="px-3 py-1.5 bg-red-950/50 hover:bg-red-900/70 text-red-300 border border-red-500/40 text-sm font-bold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                                    aria-label="Delete build"
                                >
                                    <Trash2 className="size-3.5" />
                                    {deleting ? "Deleting…" : "Delete Build"}
                                </button>
                            </EsoTooltip>
                        )}
                        <button
                            onClick={onClose}
                            className="exchange-close"
                            aria-label="Close build"
                        >
                            <X className="size-5" />
                        </button>
                    </div>
                </div>

                {/* Tab Navigation (Merged into Equipment & Comparison) */}
                <div className="rb-build-tabs">
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => setActiveTab("gear")}
                            aria-pressed={activeTab === "gear"}
                            className={`px-4 py-2 text-sm font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                activeTab === "gear"
                                    ? "bg-primary text-black "
                                    : "text-muted-foreground hover:text-foreground hover:bg-secondary border border-transparent"
                            }`}
                        >
                            Gear
                        </button>
                        <button
                            onClick={() => setActiveTab("diff")}
                            aria-pressed={activeTab === "diff"}
                            className={`px-4 py-2 text-sm font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                activeTab === "diff"
                                    ? "bg-primary text-black "
                                    : "text-muted-foreground hover:text-foreground hover:bg-secondary border border-transparent"
                            }`}
                        >
                            Compare
                        </button>
                    </div>

                    {/* Server toggle for live market pricing */}
                    {activeTab === "diff" && (
                        <div className="rb-server-toggle" aria-label="Server">
                            {["NA", "EU"].map((srv) => (
                                <button
                                    key={srv}
                                    onClick={() => setServer(srv)}
                                    aria-pressed={server === srv}
                                    className={`px-3 py-1 text-sm font-bold transition-all cursor-pointer ${
                                        server === srv ? "bg-primary text-black" : "text-muted-foreground hover:text-white"
                                    }`}
                                >
                                    {srv}
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {/* Modal Body */}
                <div className="rb-modal-body space-y-6">
                    {loading ? (
                        <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
                            <RefreshCw className="size-8 animate-spin text-primary mb-3" />
                            <p className="text-sm">Loading build…</p>
                        </div>
                    ) : !build ? (
                        <div role="alert"><p>This build could not be opened.</p>
                            <button className="exchange-secondary mt-3" onClick={() => setAttempt(value => value + 1)}>Retry</button></div>
                    ) : (
                        <>
                            {activeTab === "gear" && (
                                <div>
                                    {build.description && <p className="mb-3 text-sm text-muted-foreground">{build.description}</p>}
                                    <GearList slots={slots} label="Gear" />
                                    {build.sets?.length > 0 && <p className="character-traits"><strong>Sets:</strong> {build.sets.map(set => `${set.count} ${set.name}`).join(", ")}</p>}
                                    <p className="character-traits"><strong>Can buy:</strong> {buyable} of {slots.length}</p>
                                    {!build.is_curated && build.user_id !== user?.id && <ReportButton kind="build" id={build.id} signedIn={Boolean(user)} />}
                                </div>
                            )}

                            {/* TAB 2: MERGED COMPARISON & MARKET DEALS */}
                            {activeTab === "diff" && (
                                <div className="space-y-6">
                                    {/* Character Selector & Server Banner */}
                                    <div className="rb-comparison-controls">
                                        <div>
                                            <h3 className="font-bold text-foreground text-sm">
                                                Compare equipment
                                            </h3>
                                        </div>
                                        {characters.length > 0 ? (
                                            <div className="flex items-center gap-2">
                                                <label htmlFor="char-select" className="text-sm text-muted-foreground">Character:</label>
                                                <select
                                                    id="char-select"
                                                    value={selectedCharId}
                                                    onChange={(e) => setSelectedCharId(e.target.value)}
                                                    className="px-3 py-1.5 bg-recess border border-primary/40 text-foreground text-sm font-semibold focus:outline-none focus:border-primary"
                                                >
                                                    {characters.map((c) => (
                                                        <option key={c.id} value={c.id}>
                                                            {c.name} (Lv {c.level} {c.class})
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        ) : (
                                            <div className="text-sm text-amber-400">
                                                You have no characters yet.
                                            </div>
                                        )}
                                    </div>

                                    {/* Diff Metrics Header */}
                                    {diffData && (
                                        <div className="rb-diff-metrics">
                                            <div className="p-3.5 bg-card border border-border text-center">
                                                <div className="text-2xl font-bold text-emerald-400">
                                                    {diffData.completion_rate}%
                                                </div>
                                                <div className="text-xs text-muted-foreground mt-0.5">
                                                    Complete
                                                </div>
                                            </div>
                                            <div className="p-3.5 bg-card border border-emerald-500/20 text-center">
                                                <div className="text-2xl font-bold text-emerald-400">
                                                    {diffData.matched_count} / {diffData.total_slots}
                                                </div>
                                                <div className="text-xs text-muted-foreground mt-0.5">
                                                    Equipped
                                                </div>
                                            </div>
                                            <div className="p-3.5 bg-card border border-amber-500/20 text-center">
                                                <div className="text-2xl font-bold text-amber-400">
                                                    {diffData.trait_mismatch_count}
                                                </div>
                                                <div className="text-xs text-muted-foreground mt-0.5">
                                                    Trait mismatch
                                                </div>
                                            </div>
                                            <div className="p-3.5 bg-card border border-red-500/20 text-center">
                                                <div className="text-2xl font-bold text-red-400">
                                                    {diffData.missing_count}
                                                </div>
                                                <div className="text-xs text-muted-foreground mt-0.5">
                                                    Missing
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* Market Cost Evaluation Banner */}
                                    {dealsData && (
                                        <div className="p-4 bg-card border border-border flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                                            <div>
                                                <span className="text-xs font-bold text-primary">
                                                    Market estimate · {server}
                                                </span>
                                                <div className="text-sm font-bold text-foreground mt-0.5 flex flex-wrap items-center gap-2">
                                                    <span>Estimated cost:</span>
                                                    {dealsData.total_estimated_gold > 0 ? (
                                                        <span className="text-primary-hover tabular-nums text-base">
                                                            <Gold value={dealsData.total_estimated_gold} />
                                                        </span>
                                                    ) : diffData?.missing_count > 0 && build?.items?.some(i => i.is_tradeable) ? (
                                                        <span className="text-muted-foreground text-sm font-normal italic">
                                                            No listings found
                                                        </span>
                                                    ) : (
                                                        <span className="text-emerald-400 text-sm font-bold">
                                                            0g, nothing to buy
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-sm text-muted-foreground mt-0.5">
                                                    Based on guild trader listings on {server}.
                                                    {dealsData.different_trait_count > 0 && ` Includes ${dealsData.different_trait_count} with a different trait.`}
                                                </p>
                                            </div>

                                            {dealsData.zone_itinerary && dealsData.zone_itinerary.length > 0 && (
                                                <button
                                                    onClick={() => handleCopyZoneCommand(dealsData.zone_itinerary[0].zone_location, dealsData.zone_itinerary[0].listings)}
                                                    className="px-4 py-2 bg-secondary hover:bg-secondary text-primary border border-primary/30 text-sm font-semibold transition-all flex items-center gap-1.5 cursor-pointer shrink-0"
                                                >
                                                    {copiedZone ? (
                                                        <>
                                                            <Check className="size-3.5 text-emerald-400" /> Route copied
                                                        </>
                                                    ) : (
                                                        <>
                                                            Copy list of traders
                                                        </>
                                                    )}
                                                </button>
                                            )}
                                        </div>
                                    )}

                                    {/* Slot by Slot Diff & Market Search Rows */}
                                    {diffLoading || dealsLoading ? (
                                        <div className="py-12 text-center text-muted-foreground text-sm">
                                            <RefreshCw className="size-6 animate-spin text-primary mx-auto mb-2" />
                                            Comparing gear and prices…
                                        </div>
                                    ) : diffData?.slot_diffs ? (
                                        <div className="space-y-2.5">
                                            {diffData.slot_diffs.map((diff) => {
                                                const status = diff.status; // "matched", "trait_mismatch", "missing"
                                                const isTradeable = diff.target_item?.is_tradeable === 1;
                                                const slotDeal = dealsData?.deals_by_slot?.find(d => d.slot_id === diff.slot_id);
                                                const targetIcon = diff.target_item?.item_icon || getEsoIconUrl(diff.target_item?.icon_url);

                                                return (
                                                    <div 
                                                        key={diff.slot_id}
                                                        className="rb-diff-row"
                                                    >
                                                        {/* Column 1: Slot Icon & Target Specs */}
                                                        <div className="flex items-center gap-3 min-w-0 flex-1">
                                                            <div className="size-9 shrink-0 border border-border bg-recess p-1 flex items-center justify-center">
                                                                {targetIcon ? (
                                                                    <img src={getEsoIconUrl(targetIcon)} alt="" className="size-full object-contain" />
                                                                ) : (
                                                                    <Shield className="size-4 text-muted-foreground" />
                                                                )}
                                                            </div>

                                                            <div className="min-w-0 space-y-0.5">
                                                                <div className="flex items-center gap-2">
                                                                    <span className="text-xs font-bold text-primary">
                                                                        {diff.slot_name}
                                                                    </span>
                                                                    {isTradeable ? (
                                                                        <span className="text-xs font-bold px-1.5 py-0.2 bg-emerald-950/40 text-emerald-400 border border-emerald-500/30">
                                                                            Tradeable
                                                                        </span>
                                                                    ) : (
                                                                        <span className="text-xs font-bold px-1.5 py-0.2 bg-secondary text-muted-foreground border border-border">
                                                                            Bound
                                                                        </span>
                                                                    )}
                                                                </div>

                                                                <div className="font-bold text-sm text-foreground truncate">
                                                                    {diff.target_item.item_name}
                                                                </div>

                                                                <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-1.5">
                                                                    <span>Set: <strong className="text-gray-300 font-medium">{diff.target_item.set_name}</strong></span>
                                                                    <span>•</span>
                                                                    <span>Trait: <strong className="text-gray-300 font-medium">{diff.target_item.trait_name}</strong></span>
                                                                    {diff.target_item.enchantment && (
                                                                        <>
                                                                            <span>•</span>
                                                                            <span>Enchant: <strong className="text-gray-300 font-medium">{diff.target_item.enchantment}</strong></span>
                                                                        </>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {/* Column 2 & 3: Fixed-width Status & Market Action */}
                                                        <div className="rb-diff-actions">
                                                            {/* Status Column (Fixed width ~140px) */}
                                                            <div className="w-36 flex justify-start md:justify-center">
                                                                {status === "matched" && (
                                                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 text-sm font-semibold bg-emerald-950/50 text-emerald-400 border border-emerald-500/40">
                                                                        <CheckCircle2 className="size-3.5" /> Equipped
                                                                    </span>
                                                                )}
                                                                {status === "trait_mismatch" && (
                                                                    <div className="text-left md:text-center">
                                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold bg-amber-950/50 text-amber-400 border border-amber-500/40">
                                                                            <AlertTriangle className="size-3" /> Trait mismatch
                                                                        </span>
                                                                        <p className="text-xs text-amber-300/80 mt-0.5">
                                                                            Equipped: {diff.equipped_item?.trait_name || "Unknown"}
                                                                        </p>
                                                                    </div>
                                                                )}
                                                                {status === "missing" && (
                                                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 text-sm font-semibold bg-red-950/30 text-red-400 border border-red-500/30">
                                                                        <X className="size-3.5" /> {diff.equipped_item ? "Different item" : "Missing"}
                                                                    </span>
                                                                )}
                                                            </div>

                                                            {/* Action / Source Column (Fixed width ~170px) */}
                                                            <div className="w-44 flex items-center justify-end">
                                                                {isTradeable ? (
                                                                    <div className="flex items-center gap-1.5">
                                                                        {slotDeal?.cheapest_price ? (
                                                                            <span className="text-xs font-bold text-primary bg-recess px-2 py-1 border border-primary/30">
                                                                                <Gold value={slotDeal.cheapest_price} />
                                                                                {slotDeal.trait_matches === false && (
                                                                                    <span className="block font-normal text-amber-400">
                                                                                        {slotDeal.cheapest_trait || "Unknown trait"}
                                                                                    </span>
                                                                                )}
                                                                            </span>
                                                                        ) : null}
                                                                        <EsoTooltip content={`Search marketplace for ${diff.target_item.item_name}`} side="left">
                                                                            <button
                                                                                onClick={() => handleSearchMarketplace(diff.target_item, diff.target_item.set_name)}
                                                                                className="px-3 py-1.5 bg-primary hover:bg-primary-hover text-black font-bold text-sm transition-all flex items-center gap-1.5 cursor-pointer shrink-0"
                                                                            >
                                                                                <Search className="size-3.5" /> Search market
                                                                            </button>
                                                                        </EsoTooltip>
                                                                    </div>
                                                                ) : (
                                                                    <EsoTooltip content={diff.target_item.source_location || "Dungeon or trial"} side="left">
                                                                        <span className="text-xs text-muted-foreground text-right truncate max-w-[170px] cursor-default">
                                                                            {diff.target_item.source_location || "Dungeon or trial"}
                                                                        </span>
                                                                    </EsoTooltip>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : null}
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
export default BuildDetailModal;
