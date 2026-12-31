import React, { useState, useEffect, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import Navbar from "@/components/ui/navbar";
import { useAuth } from "@/context/AuthContext";
import { fetchCharacters, fetchCharacterTraits, fetchTraitMarketMatches } from "@/api/api";
import { Shield, Sparkles, Sword, Search, Check, Clock, User, Zap, Hammer, Scissors, Trees, Gem } from "lucide-react";
import { EsoSelect } from "@/components/ui/eso-select";
import { EsoTooltip } from "@/components/ui/tooltip";
import { researchMarketplaceUrl } from '@/lib/marketplaceFilters';
import '../styles/characters.css';

const DISCIPLINE_CONFIG = {
    "Blacksmithing": {
        name: "Blacksmithing",
        icon: <Hammer className="size-4 text-orange-400" />,
        badgeColor: "text-orange-400 border-orange-500/40 bg-orange-950/20",
        description: "Weapons & Heavy Armor lines (14 total)"
    },
    "Clothier": {
        name: "Clothier",
        icon: <Scissors className="size-4 text-emerald-400" />,
        badgeColor: "text-emerald-400 border-emerald-500/40 bg-emerald-950/20",
        description: "Light & Medium Armor lines (14 total)"
    },
    "Woodworking": {
        name: "Woodworking",
        icon: <Trees className="size-4 text-amber-400" />,
        badgeColor: "text-amber-400 border-amber-500/40 bg-amber-950/20",
        description: "Bows, Staves & Wooden Shields"
    },
    "Jewelry": {
        name: "Jewelry Crafting",
        icon: <Gem className="size-4 text-purple-400" />,
        badgeColor: "text-purple-400 border-purple-500/40 bg-purple-950/20",
        description: "Necklaces & Rings"
    }
};

const getDisciplineGroups = (disciplineName, lines) => {
    if (!lines || lines.length === 0) return [];

    if (disciplineName === "Blacksmithing") {
        const weaponTypes = ["axe", "mace", "sword", "battle axe", "battleaxe", "maul", "greatsword", "dagger"];
        const weapons = lines.filter(l => weaponTypes.includes(l.equipment_type.toLowerCase()));
        const heavyArmor = lines.filter(l => !weaponTypes.includes(l.equipment_type.toLowerCase()));

        return [
            {
                title: "Weapons",
                icon: <Sword className="size-4 text-primary" />,
                lines: weapons
            },
            {
                title: "Heavy Armor",
                icon: <Shield className="size-4 text-primary" />,
                lines: heavyArmor
            }
        ];
    }

    if (disciplineName === "Clothier") {
        const lightArmorTypes = ["robe", "jerkin", "robe & jerkin", "shoes", "gloves", "hat", "breeches", "epaulets", "sash"];
        const light = lines.filter(l => lightArmorTypes.includes(l.equipment_type.toLowerCase()));
        const medium = lines.filter(l => !lightArmorTypes.includes(l.equipment_type.toLowerCase()));

        return [
            {
                title: "Light Armor",
                icon: <Sparkles className="size-4 text-primary" />,
                lines: light
            },
            {
                title: "Medium Armor",
                icon: <Shield className="size-4 text-primary" />,
                lines: medium
            }
        ];
    }

    if (disciplineName === "Woodworking") {
        const bowStaff = lines.filter(l => l.equipment_type.toLowerCase() !== "shield");
        const shields = lines.filter(l => l.equipment_type.toLowerCase() === "shield");

        return [
            {
                title: "Bows & Staves",
                icon: <Zap className="size-4 text-primary" />,
                lines: bowStaff
            },
            {
                title: "Shields",
                icon: <Shield className="size-4 text-primary" />,
                lines: shields
            }
        ];
    }

    // Single-group disciplines (Jewelry Crafting) do not render subheaders or dividers
    return [
        {
            title: null,
            icon: null,
            lines: lines
        }
    ];
};

const TRAIT_DESCRIPTIONS = {
    "Powered": "Increases healing done.",
    "Charged": "Increases chance to apply status effects.",
    "Precise": "Increases Critical Chance.",
    "Infused": "Increases weapon/armor/jewelry enchantment power.",
    "Defending": "Increases total Armor.",
    "Training": "Increases experience gained from kills.",
    "Sharpened": "Increases Armor & Spell Penetration.",
    "Decisive": "Chance to gain additional Ultimate.",
    "Sturdy": "Reduces the cost of Block.",
    "Impenetrable": "Increases Critical Resistance and reduces durability loss.",
    "Reinforced": "Increases item's Armor rating.",
    "Well-Fitted": "Reduces Sprint and Roll Dodge cost.",
    "Invigorating": "Increases Magicka, Stamina, and Health Recovery.",
    "Divines": "Increases Mundus Stone effects.",
    "Nirnhoned": "Increases Weapon/Spell Damage or total Armor.",
    "Arcane": "Increases Maximum Magicka.",
    "Healthy": "Increases Maximum Health.",
    "Robust": "Increases Maximum Stamina.",
    "Triune": "Increases Health, Magicka, and Stamina.",
    "Bloodthirsty": "Increases damage against enemies under 25% Health.",
    "Harmony": "Increases damage, healing, and resource restore from Synergies.",
    "Swift": "Increases Movement Speed."
};

/**
 * Generates a clean marketplace navigation URL using structured category, subcategory, and trait filters
 * instead of raw keyword substring searches.
 */
export function getMarketplaceUrlForTrait(craftingType, equipmentType, traitName, server = 'NA') {
    return researchMarketplaceUrl(craftingType, equipmentType, traitName, server);
}

export function TraitTracker() {
    const { user } = useAuth();
    const navigate = useNavigate();

    const [characters, setCharacters] = useState([]);
    const [selectedCharId, setSelectedCharId] = useState(null);
    const [server, setServer] = useState("NA");
    const [activeTab, setActiveTab] = useState("Blacksmithing");

    const [traitData, setTraitData] = useState(null);
    const [marketMatches, setMarketMatches] = useState(null);
    const [loading, setLoading] = useState(true);
    const [searchFodderQuery, setSearchFodderQuery] = useState("");

    // Load user characters
    useEffect(() => {
        fetchCharacters().then((res) => {
            if (res && res.characters && res.characters.length > 0) {
                setCharacters(res.characters);
                setSelectedCharId(res.characters[0].id);
            } else {
                setLoading(false);
            }
        }).catch(() => setLoading(false));
    }, [user]);

    // Load character trait matrix
    const loadTraits = async (charId) => {
        if (!charId) return;
        setLoading(true);
        try {
            const res = await fetchCharacterTraits(charId);
            if (res && res.success) {
                setTraitData(res);
            }
        } catch (e) {
            console.error("Failed to load character traits:", e);
        } finally {
            setLoading(false);
        }
    };

    // Load live market fodder matches
    const loadMarketMatches = async (charId, currentServer) => {
        if (!charId) return;
        try {
            const res = await fetchTraitMarketMatches(charId, { server: currentServer, limitPerTrait: 3 });
            if (res && res.success) {
                setMarketMatches(res);
            }
        } catch (e) {
            console.error("Failed to load trait market matches:", e);
        }
    };

    useEffect(() => {
        if (selectedCharId) {
            loadTraits(selectedCharId);
            loadMarketMatches(selectedCharId, server);
        }
    }, [selectedCharId, server]);

    // Map market matches by `${equipment_type}_${trait_id}` for instant cell lookup
    const matchLookup = useMemo(() => {
        if (!marketMatches || !marketMatches.matches) return {};
        const map = {};
        for (const m of marketMatches.matches) {
            if (m.cheapest_listing) {
                map[`${m.equipment_type}_${m.trait_id}`] = m;
            }
        }
        return map;
    }, [marketMatches]);

    const characterOptions = useMemo(() => {
        return characters.map((c) => ({
            value: String(c.id),
            label: `${c.name} (Lvl ${c.level} ${c.class})`,
            icon: <User className="size-4 text-primary" />
        }));
    }, [characters]);

    const activeDisciplineData = useMemo(() => {
        if (!traitData || !traitData.disciplines) return null;
        return traitData.disciplines.find(d => d.crafting_type === activeTab);
    }, [traitData, activeTab]);

    // Filter market fodder list
    const filteredFodderMatches = useMemo(() => {
        if (!marketMatches || !marketMatches.matches) return [];
        const q = searchFodderQuery.trim().toLowerCase();
        return marketMatches.matches.filter(m => {
            if (!m.cheapest_listing) return false;
            if (!q) return true;
            return (
                m.equipment_type.toLowerCase().includes(q) ||
                m.trait_name.toLowerCase().includes(q) ||
                m.crafting_type.toLowerCase().includes(q) ||
                (m.cheapest_listing.guild_name && m.cheapest_listing.guild_name.toLowerCase().includes(q)) ||
                (m.cheapest_listing.location && m.cheapest_listing.location.toLowerCase().includes(q)) ||
                (m.cheapest_listing.item_name && m.cheapest_listing.item_name.toLowerCase().includes(q))
            );
        });
    }, [marketMatches, searchFodderQuery]);

    return (
        <div className="exchange-page trait-page min-h-screen bg-background text-foreground flex flex-col">
            <Navbar />

            {/* Header Banner */}
            <header className="exchange-container">
                <div className="exchange-page-heading character-heading">
                    <h1>Trait research</h1>

                    {/* Character and server */}
                    <div className="trait-header-controls">
                        {characters.length > 0 ? (
                            <div className="trait-character-select">
                                <EsoSelect
                                    className="w-full"
                                    value={String(selectedCharId)}
                                    onChange={(val) => setSelectedCharId(Number(val))}
                                    options={characterOptions}
                                    placeholder="Select Character"
                                    aria-label="Select character for trait research"
                                />
                            </div>
                        ) : (
                            <Link
                                to="/characters"
                                className="px-4 py-2 bg-primary text-black font-bold text-xs"
                            >
                                + Add character
                            </Link>
                        )}

                        
                        <div className="trait-server-select flex border border-border bg-recess p-0.5" role="group" aria-label="Server">
                            <button
                                onClick={() => setServer("NA")}
                                aria-pressed={server === "NA"}
                                className={`px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                                    server === "NA"
                                        ? "bg-primary text-black "
                                        : "text-muted-foreground hover:text-white"
                                }`}
                            >
                                NA
                            </button>
                            <button
                                onClick={() => setServer("EU")}
                                aria-pressed={server === "EU"}
                                className={`px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                                    server === "EU"
                                        ? "bg-primary text-black "
                                        : "text-muted-foreground hover:text-white"
                                }`}
                            >
                                EU
                            </button>
                        </div>
                    </div>
                </div>
            </header>

            {/* Main Content Area */}
            <main className="exchange-container trait-content w-full flex-1 space-y-6 pb-8">

                {traitData && (
                    <div className="trait-progress">
                        <p>{traitData.total_researched} of {traitData.total_traits} traits researched ({traitData.completion_percentage}%){traitData.total_researching > 0 && `, ${traitData.total_researching} in progress`}</p>
                        <div className="trait-progress-bar" aria-hidden="true"><div style={{ width: `${traitData.completion_percentage}%` }} /></div>
                    </div>
                )}

                {/* Discipline & Fodder Navigation Tabs */}
                <div className="trait-tabs flex items-center justify-between border-b border-border overflow-x-auto gap-2" aria-label="Crafting skills">
                    <div className="flex items-center gap-1 py-2">
                        {Object.keys(DISCIPLINE_CONFIG).map((key) => {
                            const config = DISCIPLINE_CONFIG[key];
                            const isActive = activeTab === key;
                            return (
                                <button
                                    key={key}
                                    onClick={() => setActiveTab(key)}
                                    aria-pressed={isActive}
                                    className={`px-3.5 py-2 text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shrink-0 ${
                                        isActive
                                            ? "bg-primary text-black font-semibold"
                                            : "text-muted-foreground hover:text-foreground hover:bg-white/5 border border-transparent"
                                    }`}
                                >
                                    <span>{config.name}</span>
                                </button>
                            );
                        })}

                        {/* Fodder Market Feed Tab */}
                        <button
                            onClick={() => setActiveTab("MarketFodder")}
                            aria-pressed={activeTab === "MarketFodder"}
                            className={`px-3.5 py-2 text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shrink-0 border ${
                                activeTab === "MarketFodder"
                                    ? "bg-primary text-black border-primary"
                                    : "text-muted-foreground border-transparent hover:text-foreground"
                            }`}
                        >
                            <span>For sale{marketMatches && ` (${marketMatches.available_matches_count})`}</span>
                        </button>
                    </div>
                </div>

                {/* Matrix Content */}
                {loading ? (
                    <p className="page-message">Loading research…</p>
                ) : characters.length === 0 ? (
                    <div className="page-message">
                        <h2>No characters yet</h2>
                        <p>Add a character, or run the ESOTrade addon in game.</p>
                        <Link to="/characters" className="exchange-primary">Open characters</Link>
                    </div>
                ) : activeTab === "MarketFodder" ? (
                    /* Market Fodder Shopping List View */
                    <div className="space-y-4">
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card p-4 border border-border">
                            <h2 className="text-base font-semibold">Items with traits you still need</h2>
                            <div className="relative w-full sm:w-72">
                                <Search className="size-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                                <input
                                    type="text"
                                    value={searchFodderQuery}
                                    onChange={(e) => setSearchFodderQuery(e.target.value)}
                                    placeholder="Item, trait or zone"
                                    aria-label="Filter by item, trait or zone"
                                    className="w-full pl-9 pr-3 py-1.5 bg-recess border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
                                />
                            </div>
                        </div>

                        {filteredFodderMatches.length === 0 ? (
                            <p className="page-message">{searchFodderQuery ? "No matches." : "Nothing for sale right now has a trait you still need."}</p>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                {filteredFodderMatches.map((m) => {
                                    const listing = m.cheapest_listing;
                                    return (
                                        <div 
                                            key={`${m.equipment_type}_${m.trait_id}`}
                                            className="p-4 bg-card border border-border hover:border-primary/50 transition-all flex flex-col justify-between space-y-3"
                                        >
                                            <div>
                                                <div className="flex items-start justify-between gap-2 mb-2">
                                                    <span className="px-2 py-0.5 bg-background border border-border text-xs font-bold text-primary">
                                                        {m.crafting_type}
                                                    </span>
                                                    <span className="px-2 py-0.5 bg-amber-950/30 border border-amber-500/30 text-xs font-bold text-amber-300">
                                                        {m.trait_name}
                                                    </span>
                                                </div>
                                                <h4 className="font-bold text-sm text-foreground">
                                                    {listing.item_name || `${m.equipment_type} of ${m.trait_name}`}
                                                </h4>
                                                <div className="text-xs text-muted-foreground mt-1 space-y-0.5">
                                                    <p>Guild: <span className="text-primary">{listing.guild_name || "Unknown guild"}</span></p>
                                                    <p>Location: {listing.location || "Unknown location"}</p>
                                                </div>
                                            </div>

                                            <div className="pt-3 border-t border-border flex items-center justify-between">
                                                <div>
                                                    <span className="text-xs text-muted-foreground block">Lowest price</span>
                                                    <span className="text-base font-bold font-mono text-primary">
                                                        {listing.price.toLocaleString()}g
                                                    </span>
                                                </div>
                                                <button
                                                    onClick={() => navigate(getMarketplaceUrlForTrait(m.crafting_type, m.equipment_type, m.trait_name, server))}
                                                    className="px-3 py-1.5 bg-primary hover:bg-primary text-black font-bold text-xs transition-all flex items-center gap-1 cursor-pointer"
                                                >
                                                    Show listings
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                ) : (
                    /* 9-Trait Matrix Table */
                    activeDisciplineData && (
                        <div className="trait-matrix bg-card border border-border overflow-x-auto" role="region" aria-label={`${activeDisciplineData.crafting_type} research matrix, scroll horizontally to view all traits`} tabIndex={0}>
                            <table className="w-full text-left border-collapse min-w-[1080px]">
                                <caption className="sr-only">{activeDisciplineData.crafting_type} traits.</caption>
                                <thead>
                                    <tr className="border-b border-border bg-secondary">
                                        <th className="py-3.5 px-4 text-xs font-bold text-primary w-48">
                                            Equipment
                                        </th>
                                        {activeDisciplineData.lines[0]?.traits.map((t) => (
                                            <th 
                                                key={t.trait_id} 
                                                className="py-3.5 px-2.5 text-xs font-bold text-center text-foreground border-l border-border/50"
                                            >
                                                <EsoTooltip 
                                                    title={t.trait_name} 
                                                    content={TRAIT_DESCRIPTIONS[t.trait_name] || "No description"}
                                                    side="top"
                                                >
                                                    <span tabIndex={0} className="cursor-help inline-block">{t.trait_name}</span>
                                                </EsoTooltip>
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/50">
                                    {getDisciplineGroups(activeDisciplineData.crafting_type, activeDisciplineData.lines).map((group, groupIdx) => {
                                        const groupTotalKnown = group.lines.reduce((acc, l) => acc + l.traits.filter(t => t.research_status === "COMPLETED").length, 0);
                                        const groupTotalTraits = group.lines.length * 9;
                                        const groupPercent = groupTotalTraits > 0 ? Math.round((groupTotalKnown / groupTotalTraits) * 100) : 0;

                                        return (
                                            <React.Fragment key={group.title || `group_${groupIdx}`}>
                                                {/* Section Header Divider (only for disciplines with divisions like Blacksmithing, Clothier, Woodworking) */}
                                                {group.title && (
                                                    <tr className="bg-card border-y border-border">
                                                        <td 
                                                            colSpan={(activeDisciplineData.lines[0]?.traits?.length || 9) + 1}
                                                            className="py-2.5 px-4 text-xs font-bold text-primary bg-card"
                                                        >
                                                            <div className="flex items-center justify-between">
                                                                <div className="flex items-center gap-2">
                                                                    {group.icon}
                                                                    <span>{group.title}</span>
                                                                </div>
                                                                <span className="text-xs font-mono text-muted-foreground normal-case font-medium">
                                                                    {groupTotalKnown}/{groupTotalTraits} known ({groupPercent}%)
                                                                </span>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                )}

                                                {/* Individual Equipment Line Rows */}
                                                {group.lines.map((line) => {
                                                    const completedInLine = line.traits.filter(t => t.research_status === "COMPLETED").length;
                                                    return (
                                                        <tr key={line.equipment_type} className="hover:bg-secondary/60 transition-colors">
                                                            {/* Line Header & Progress */}
                                                            <th scope="row" className="trait-equipment-name py-3 px-4 font-normal">
                                                                <div className="font-bold text-sm text-foreground">
                                                                    {line.equipment_type}
                                                                </div>
                                                                <div className="text-xs text-muted-foreground font-mono mt-0.5">
                                                                    {completedInLine}/9 known ({Math.round((completedInLine / 9) * 100)}%)
                                                                </div>
                                                            </th>

                                                            {/* 9 Trait Status Cells */}
                                                            {line.traits.map((t) => {
                                                                const status = t.research_status; // "UNKNOWN", "RESEARCHING", "COMPLETED"
                                                                const cellKey = `${line.equipment_type}_${t.trait_id}`;
                                                                const marketFodder = matchLookup[cellKey];

                                                                let cellBg = "bg-recess/50";
                                                                let statusIcon = null;
                                                                let statusBadge = "text-red-400";

                                                                if (status === "COMPLETED") {
                                                                    cellBg = "bg-emerald-950/25 border-emerald-500/40";
                                                                    statusIcon = <Check className="size-4 text-emerald-400 mx-auto" />;
                                                                    statusBadge = "text-emerald-400";
                                                                } else if (status === "RESEARCHING") {
                                                                    cellBg = "bg-amber-950/30 border-amber-500/40";
                                                                    statusIcon = <Clock className="size-4 text-amber-400 mx-auto" />;
                                                                    statusBadge = "text-amber-400";
                                                                } else {
                                                                    statusIcon = <span className="size-2 rounded-full bg-red-500/50 block mx-auto" />;
                                                                }

                                                                const cellTooltipTitle = `${line.equipment_type} — ${t.trait_name}`;
                                                                const cellTooltipDesc = status === "COMPLETED" 
                                                                    ? `Researched on this character. ${TRAIT_DESCRIPTIONS[t.trait_name] || ""}`
                                                                    : status === "RESEARCHING"
                                                                        ? `Currently researching at crafting station. ${TRAIT_DESCRIPTIONS[t.trait_name] || ""}`
                                                                        : marketFodder
                                                                            ? `Missing trait. Lowest price: ${marketFodder.cheapest_listing.price.toLocaleString()}g @ ${marketFodder.cheapest_listing.location}. Click to buy.`
                                                                            : `Find a research item. ${TRAIT_DESCRIPTIONS[t.trait_name] || ""}`;

                                                                const marketUrl = getMarketplaceUrlForTrait(activeDisciplineData.crafting_type, line.equipment_type, t.trait_name, server);

                                                                return (
                                                                    <td 
                                                                        key={t.trait_id} 
                                                                        className={`py-2 px-1 text-center border-l border-border/40 select-none ${cellBg}`}
                                                                    >
                                                                        <EsoTooltip title={cellTooltipTitle} content={cellTooltipDesc} side="top">
                                                                            <div tabIndex={status === "UNKNOWN" ? undefined : 0} aria-label={`${cellTooltipTitle}: ${status === "COMPLETED" ? "Known" : status === "RESEARCHING" ? "In progress" : "Missing"}`} className="flex flex-col items-center justify-center min-h-[76px]">
                                                                                {statusIcon}
                                                                                <span className={`text-xs font-bold mt-1 ${statusBadge}`}>
                                                                                    {status === "COMPLETED" ? "Known" : status === "RESEARCHING" ? "In Progress" : "Missing"}
                                                                                </span>

                                                                                {/* Search Market / Fodder Price Button for UNKNOWN Traits */}
                                                                                {status === "UNKNOWN" && (
                                                                                    marketFodder ? (
                                                                                        <button 
                                                                                            onClick={() => navigate(marketUrl)}
                                                                                            aria-label={`Search ${line.equipment_type} with ${t.trait_name}, from ${marketFodder.cheapest_listing.price.toLocaleString()} gold`}
                                                                                            className="mt-1 px-1.5 py-0.5 bg-secondary border border-primary/40 text-primary text-xs font-mono font-bold hover:bg-primary hover:text-black transition-colors cursor-pointer flex items-center gap-0.5"
                                                                                        >
                                                                                            <span>{marketFodder.cheapest_listing.price.toLocaleString()}g</span>
                                                                                        </button>
                                                                                    ) : (
                                                                                        <button 
                                                                                            onClick={() => navigate(marketUrl)}
                                                                                            aria-label={`Search ${line.equipment_type} with ${t.trait_name} in marketplace`}
                                                                                            className="mt-1 px-1.5 py-0.5 bg-secondary border border-border hover:border-primary text-muted-foreground hover:text-primary text-xs font-bold transition-all cursor-pointer flex items-center gap-0.5"
                                                                                        >
                                                                                            <Search className="size-2.5" />
                                                                                            <span>Market</span>
                                                                                        </button>
                                                                                    )
                                                                                )}
                                                                            </div>
                                                                        </EsoTooltip>
                                                                    </td>
                                                                );
                                                            })}
                                                        </tr>
                                                    );
                                                })}
                                            </React.Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )
                )}
            </main>
        </div>
    );
}

export default TraitTracker;
