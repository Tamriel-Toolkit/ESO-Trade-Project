import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/ui/navbar';
import { useAuth } from '../context/AuthContext';
import { fetchCharacters, createCharacter, deleteCharacter } from '../api/api';
import { Shield, Sparkles, Trash2, User, X, Flame, Zap, Sword, Skull, Sun, BookOpen } from "lucide-react";
import { AldmeriDominionIcon, EbonheartPactIcon, DaggerfallCovenantIcon, getAllianceIcon } from '../components/ui/alliance-icons';
import { EsoSelect } from '../components/ui/eso-select';
import { CharacterProfileModal } from '../components/character/CharacterProfileModal';
import '../styles/characters.css';
import { useDialogFocus } from '../hooks/useDialogFocus';

const ALLIANCE_NAMES = {
    1: { name: "Aldmeri Dominion", color: "text-primary border-primary/40 bg-amber-950/20" },
    2: { name: "Ebonheart Pact", color: "text-red-400 border-red-600/40 bg-red-950/20" },
    3: { name: "Daggerfall Covenant", color: "text-blue-400 border-blue-600/40 bg-blue-950/20" }
};

export default function CharacterManager() {
    const { user } = useAuth();
    const [characters, setCharacters] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedAllianceFilter, setSelectedAllianceFilter] = useState(0); // 0 = All
    const [selectedClassFilter, setSelectedClassFilter] = useState(""); // "" = All
    const [showAddModal, setShowAddModal] = useState(false);
    const [selectedCharacterProfile, setSelectedCharacterProfile] = useState(null);
    const [form, setForm] = useState({ name: '', class: 'Dragonknight', level: 50, alliance: 1, master_crafter_unlocked: 0 });
    const addDialogRef = useDialogFocus(showAddModal, () => setShowAddModal(false));

    const loadRoster = async () => {
        setLoading(true);
        const res = await fetchCharacters();
        if (res && res.characters) {
            setCharacters(res.characters);
        }
        setLoading(false);
    };

    useEffect(() => {
        loadRoster();
    }, [user]);

    const handleAddCharacter = async (e) => {
        e.preventDefault();
        const res = await createCharacter(form);
        if (res.success) {
            setShowAddModal(false);
            setForm({ name: '', class: 'Dragonknight', level: 50, alliance: 1, master_crafter_unlocked: 0 });
            loadRoster();
        } else {
            alert("Failed to add character: " + res.error);
        }
    };

    const handleDelete = async (id, name, e) => {
        e.stopPropagation();
        if (window.confirm(`Are you sure you want to remove ${name}?`)) {
            const res = await deleteCharacter(id);
            if (res.success) {
                loadRoster();
            } else {
                alert("Failed to delete character: " + res.error);
            }
        }
    };

    // Derived statistics
    const filteredCharacters = useMemo(() => {
        return characters.filter(c => {
            const matchesAlliance = selectedAllianceFilter === 0 || Number(c.alliance) === Number(selectedAllianceFilter);
            const matchesClass = !selectedClassFilter || c.class === selectedClassFilter;
            return matchesAlliance && matchesClass;
        });
    }, [characters, selectedAllianceFilter, selectedClassFilter]);

    // Dropdown Options with SVG Alliance Crest Icons & Class Symbols
    const allianceOptions = [
        { value: 0, label: "All Alliances", icon: <Shield className="size-4 text-primary" /> },
        { value: 1, label: "Aldmeri Dominion", icon: <AldmeriDominionIcon className="size-4" /> },
        { value: 2, label: "Ebonheart Pact", icon: <EbonheartPactIcon className="size-4" /> },
        { value: 3, label: "Daggerfall Covenant", icon: <DaggerfallCovenantIcon className="size-4" /> }
    ];

    const classOptions = [
        { value: "", label: "All Classes", icon: <User className="size-4 text-primary" /> },
        { value: "Dragonknight", label: "Dragonknight", icon: <Flame className="size-4 text-orange-400" /> },
        { value: "Sorcerer", label: "Sorcerer", icon: <Zap className="size-4 text-purple-400" /> },
        { value: "Nightblade", label: "Nightblade", icon: <Sword className="size-4 text-red-400" /> },
        { value: "Warden", label: "Warden", icon: <Sparkles className="size-4 text-emerald-400" /> },
        { value: "Necromancer", label: "Necromancer", icon: <Skull className="size-4 text-cyan-400" /> },
        { value: "Templar", label: "Templar", icon: <Sun className="size-4 text-primary" /> },
        { value: "Arcanist", label: "Arcanist", icon: <BookOpen className="size-4 text-lime-400" /> }
    ];

    return (
        <div className="exchange-page character-page min-h-screen bg-background text-foreground flex flex-col">
            <Navbar />

            {/* Header Banner aligned with the shared marketplace container. */}
            <header className="exchange-container">
                <div className="exchange-page-heading character-heading">
                    <h1>Characters</h1>
                    {user && <button
                        onClick={() => setShowAddModal(true)}
                        className="px-4 py-2.5 bg-primary hover:bg-primary text-background font-bold text-xs flex items-center gap-2 transition-all cursor-pointer"
                    >
                        Add character
                    </button>}
                </div>
            </header>

            {/* Main Content Container */}
            <main className="exchange-container character-content w-full flex-1 space-y-6 pb-8">
                
                {/* Character Cards Roster Grid */}
                <div>
                    {user && <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4 border-b border-border pb-3">
                        <p className="text-muted-foreground" role="status">{user && !loading ? `${filteredCharacters.length} ${filteredCharacters.length === 1 ? "character" : "characters"}` : ""}</p>

                        {/* Dual Alliance & Class Custom Icon Dropdowns */}
                        <div className="flex flex-wrap items-center gap-2.5">
                            {/* Alliance Filter Custom Dropdown */}
                            <EsoSelect
                                value={selectedAllianceFilter}
                                onChange={(val) => setSelectedAllianceFilter(Number(val))}
                                options={allianceOptions}
                                placeholder="Select Alliance"
                                aria-label="Filter by alliance"
                            />

                            {/* Class Filter Custom Dropdown */}
                            <EsoSelect
                                value={selectedClassFilter}
                                onChange={(val) => setSelectedClassFilter(String(val))}
                                options={classOptions}
                                placeholder="Select Class"
                                aria-label="Filter by class"
                            />

                            {/* Reset Filters Quick Button */}
                            {(selectedAllianceFilter !== 0 || selectedClassFilter !== "") && (
                                <button
                                    onClick={() => {
                                        setSelectedAllianceFilter(0);
                                        setSelectedClassFilter("");
                                    }}
                                    className="px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground bg-secondary border border-border hover:border-primary/40 flex items-center gap-1 cursor-pointer"
                                >
                                    <X className="w-3 h-3" /> Reset
                                </button>
                            )}
                        </div>
                    </div>}

                    {!user ? (
                        <div className="page-message">
                            <h2>Sign in to see your characters</h2>
                            <p>The ESOTrade addon adds their gear and trait research.</p>
                            <Link to="/login" state={{ from: { pathname: '/characters' } }} className="exchange-primary">Sign in</Link>
                        </div>
                    ) : loading ? (
                        <div className="text-center py-12 text-muted-foreground text-xs">Loading characters…</div>
                    ) : filteredCharacters.length === 0 ? (
                        <div className="page-message">
                            <h2>{selectedAllianceFilter !== 0 || selectedClassFilter !== "" ? "No matches" : "No characters yet"}</h2>
                            <p>{selectedAllianceFilter !== 0 || selectedClassFilter !== "" ? "No characters match these filters." : "Add one here, or run the ESOTrade addon in game."}</p>
                        </div>
                    ) : (
                        <div className="roster-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {filteredCharacters.map((c) => {
                                const allianceObj = ALLIANCE_NAMES[c.alliance] || ALLIANCE_NAMES[1];
                                const isMasterCrafter = Boolean(c.master_crafter_unlocked);

                                return (
                                    <div
                                        key={c.id}
                                        onClick={() => setSelectedCharacterProfile(c)}
                                        className="roster-character relative group"
                                    >
                                        {/* Top Row: Character Name & Master Crafter Badge */}
                                        <div className="flex items-start justify-between gap-2">
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    <h3 className="text-lg text-foreground">
                                                        <button type="button" className="roster-open" onClick={() => setSelectedCharacterProfile(c)} aria-label={`View ${c.name}'s equipment`}>
                                                            <span className="roster-class-icon" aria-hidden="true">{classOptions.find(option => option.value === c.class)?.icon || <User className="size-5" />}</span>
                                                            <span>{c.name}</span>
                                                        </button>
                                                    </h3>
                                                    {/* MASTER CRAFTER ICON BADGE */}
                                                    {isMasterCrafter && (
                                                        <span className="text-xs text-muted-foreground">Master Crafter</span>
                                                    )}
                                                </div>
                                                <div className="text-xs mt-1.5 flex items-center gap-2">
                                                    <span className={`px-2.5 py-0.5 text-xs font-semibold border flex items-center gap-1.5 ${allianceObj.color}`}>
                                                        {getAllianceIcon(c.alliance, "size-3.5")}
                                                        <span>{allianceObj.name}</span>
                                                    </span>
                                                </div>
                                            </div>

                                            <button
                                                    onClick={(e) => handleDelete(c.id, c.name, e)}
                                                    className="roster-remove p-2 text-muted-foreground hover:text-red-300 transition-colors cursor-pointer"
                                                    aria-label={`Remove ${c.name}`}
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                        </div>

                                        {/* Class & Level Badges */}
                                        <div className="roster-facts grid grid-cols-2 gap-3 pt-2">
                                            <div className={`flex flex-col items-start`}>
                                                <span className="text-xs text-muted-foreground">Class</span>
                                                <span className="text-xs font-bold">{c.class || "Dragonknight"}</span>
                                            </div>

                                            <div className="p-2.5 border border-border bg-background text-zinc-200 flex flex-col items-start">
                                                <span className="text-xs text-muted-foreground">Level / CP</span>
                                                <span className="text-xs font-bold font-mono text-primary">
                                                    Lvl {c.level || 50}
                                                </span>
                                            </div>
                                        </div>

                                        {/* Sync Footer */}
                                        <div className="border-t border-border pt-3 text-xs text-muted-foreground flex items-center justify-between font-mono">
                                            <span className="flex items-center gap-1">
                                                                                                Updated: {c.last_sync_at ? new Date(c.last_sync_at).toLocaleDateString() : 'Never'}
                                            </span>
                                            <span className="text-primary font-semibold flex items-center gap-1 text-xs">
                                                View gear
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </main>

            {/* Character Loadout & Anatomical Diagram Profile Modal */}
            {selectedCharacterProfile && (
                <CharacterProfileModal
                    character={selectedCharacterProfile}
                    onClose={() => setSelectedCharacterProfile(null)}
                />
            )}

            {/* Add Character Modal */}
            {showAddModal && (
                <div className="character-add-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" role="dialog" aria-modal="true" aria-labelledby="add-character-title">
                    <div ref={addDialogRef} tabIndex={-1} className="character-add-panel w-full max-w-md bg-card border border-primary/60 p-6 text-foreground space-y-4">
                        <div className="flex items-center justify-between border-b border-border pb-3">
                            <h2 id="add-character-title" className="text-lg text-foreground flex items-center gap-2">
                                Add character</h2>
                            <button type="button" aria-label="Close add character" onClick={() => setShowAddModal(false)} className="text-muted-foreground hover:text-foreground p-2">
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <form onSubmit={handleAddCharacter} className="space-y-4 text-xs">
                            <div>
                                <label htmlFor="character-name" className="block text-muted-foreground mb-1">Character name</label>
                                <input
                                    id="character-name"
                                    type="text"
                                    required
                                    value={form.name}
                                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                                    className="w-full px-3 py-2 bg-background border border-border text-foreground text-sm focus:border-primary focus:outline-none"
                                    placeholder="e.g. Parabellam"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label htmlFor="character-class" className="block text-muted-foreground mb-1">Class</label>
                                    <select
                                        id="character-class"
                                        value={form.class}
                                        onChange={(e) => setForm({ ...form, class: e.target.value })}
                                        className="w-full px-3 py-2 bg-background border border-border text-foreground text-xs focus:border-primary focus:outline-none"
                                    >
                                        <option value="Dragonknight">Dragonknight</option>
                                        <option value="Sorcerer">Sorcerer</option>
                                        <option value="Nightblade">Nightblade</option>
                                        <option value="Warden">Warden</option>
                                        <option value="Necromancer">Necromancer</option>
                                        <option value="Templar">Templar</option>
                                        <option value="Arcanist">Arcanist</option>
                                    </select>
                                </div>

                                <div>
                                    <label htmlFor="character-alliance" className="block text-muted-foreground mb-1">Alliance</label>
                                    <select
                                        id="character-alliance"
                                        value={form.alliance}
                                        onChange={(e) => setForm({ ...form, alliance: Number(e.target.value) })}
                                        className="w-full px-3 py-2 bg-background border border-border text-foreground text-xs focus:border-primary focus:outline-none"
                                    >
                                        <option value={1}>Aldmeri Dominion</option>
                                        <option value={2}>Ebonheart Pact</option>
                                        <option value={3}>Daggerfall Covenant</option>
                                    </select>
                                </div>
                            </div>

                            <div className="p-3 bg-background border border-border text-xs text-muted-foreground">
                                <strong className="text-primary">Master Crafter.</strong> The ESOTrade addon verifies this achievement when you scan a guild trader.
                            </div>

                            <div className="flex justify-end gap-2 pt-4 border-t border-border">
                                <button
                                    type="button"
                                    onClick={() => setShowAddModal(false)}
                                    className="px-4 py-2 bg-secondary border border-border text-muted-foreground text-xs font-bold hover:bg-muted"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-4 py-2 bg-primary text-background font-bold text-xs hover:bg-primary"
                                >
                                    Save Character
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
