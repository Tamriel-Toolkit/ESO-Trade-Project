import React, { useState, useEffect } from "react";
import { Link, useMatch, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Shield, Sparkles, Sword, Search, Plus, RefreshCw, User, BookOpen, Trash2, Flame, Zap, Skull, Sun, Award, Crosshair } from "lucide-react";
import { fetchBuilds, deleteCustomBuild } from "@/api/api";
import { useAuth } from "@/context/AuthContext";
import Navbar from "@/components/ui/navbar";
import { EsoSelect } from "@/components/ui/eso-select";
import { EsoTooltip } from "@/components/ui/tooltip";
import { BuildDetailModal } from "@/components/builds/BuildDetailModal";
import { BuildCreatorModal } from "@/components/builds/BuildCreatorModal";
import "@/styles/requests-builds.css";

const CLASS_OPTIONS = [
    { value: "All Classes", label: "All Classes", icon: <User className="size-4 text-primary" /> },
    { value: "Arcanist", label: "Arcanist", icon: <BookOpen className="size-4 text-lime-400" /> },
    { value: "Dragonknight", label: "Dragonknight", icon: <Flame className="size-4 text-orange-400" /> },
    { value: "Necromancer", label: "Necromancer", icon: <Skull className="size-4 text-cyan-400" /> },
    { value: "Nightblade", label: "Nightblade", icon: <Sword className="size-4 text-red-400" /> },
    { value: "Sorcerer", label: "Sorcerer", icon: <Zap className="size-4 text-purple-400" /> },
    { value: "Templar", label: "Templar", icon: <Sun className="size-4 text-primary-hover" /> },
    { value: "Warden", label: "Warden", icon: <Sparkles className="size-4 text-emerald-400" /> }
];

const ROLE_OPTIONS = [
    { value: "All Roles", label: "All Roles", icon: <Shield className="size-4 text-primary" /> },
    { value: "Magicka DPS", label: "Magicka DPS", icon: <Zap className="size-4 text-sky-400" /> },
    { value: "Stamina DPS", label: "Stamina DPS", icon: <Sword className="size-4 text-emerald-400" /> },
    { value: "Tank", label: "Tank", icon: <Shield className="size-4 text-amber-400" /> },
    { value: "Healer", label: "Healer", icon: <Sun className="size-4 text-yellow-300" /> },
    { value: "Solo / Arena", label: "Solo / Arena", icon: <Award className="size-4 text-purple-400" /> },
    { value: "PvP", label: "PvP", icon: <Crosshair className="size-4 text-red-400" /> }
];

const ROLE_STYLES = {
    "Magicka DPS": "text-sky-400 border-sky-500/40 bg-sky-950/20",
    "Stamina DPS": "text-emerald-400 border-emerald-500/40 bg-emerald-950/20",
    "Tank": "text-amber-400 border-amber-500/40 bg-amber-950/20",
    "Healer": "text-yellow-300 border-yellow-500/40 bg-yellow-950/20",
    "Solo / Arena": "text-purple-400 border-purple-500/40 bg-purple-950/20",
    "PvP": "text-red-400 border-red-500/40 bg-red-950/20"
};

export function BuildExplorer() {
    const { user } = useAuth();
    const [builds, setBuilds] = useState([]);
    const [loading, setLoading] = useState(true);
    const [params, setParams] = useSearchParams();
    const selectedClass = params.get("class") || "All Classes";
    const selectedRole = params.get("role") || "All Roles";
    const submittedSearch = params.get("search") || "";
    const [searchQuery, setSearchQuery] = useState(submittedSearch);
    useEffect(() => { setSearchQuery(submittedSearch); }, [submittedSearch]);
    const rawPage = Number(params.get("page"));
    const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const updateBrowse = (patch, replace = false) => {
        setParams(current => {
            const next = new URLSearchParams(current);
            for (const [key, value] of Object.entries(patch)) {
                if (!value || (key === "page" && value === 1)) next.delete(key);
                else next.set(key, String(value));
            }
            return next;
        }, { replace });
    };
    const setPage = (value, replace = false) => updateBrowse({ page: value }, replace);
    const [total, setTotal] = useState(0);
    const [error, setError] = useState(false);
    const [revision, setRevision] = useState(0);
    const pageSize = 24;
    const loadBuilds = () => setRevision(value => value + 1);
    
    // Modal states
    const location = useLocation();
    const navigate = useNavigate();
    const inspectBuildId = useMatch("/builds/:buildId")?.params.buildId;
    const inspectInitialTab = new URLSearchParams(location.search).get("tab") === "diff" ? "diff" : "gear";
    const browse = new URLSearchParams(params);
    browse.delete("tab");
    const browseLocation = "/builds" + (browse.size ? "?" + browse : "");
    const closeBuild = () => location.state?.fromBuildList ? navigate(-1) : navigate(browseLocation, { replace: true });
    const [isCreatorOpen, setIsCreatorOpen] = useState(false);

    useEffect(() => {
        let active = true;
        setLoading(true);
        setError(false);
        fetchBuilds({
            class: selectedClass !== "All Classes" ? selectedClass : undefined,
            role: selectedRole !== "All Roles" ? selectedRole : undefined,
            search: submittedSearch || undefined,
            limit: pageSize, offset: (page - 1) * pageSize,
        }).then(result => {
            if (!active) return;
            if (!result?.success) throw new Error("Build search failed");
            const total = result.total ?? result.builds.length;
            const lastPage = Math.max(1, Math.ceil(total / pageSize));
            if (page > lastPage) { setPage(lastPage, true); return; }
            setTotal(total);
            setBuilds(result.builds);
            setLoading(false);
        }).catch(() => {
            if (active) { setError(true); setLoading(false); }
        });
        return () => { active = false; };
    }, [selectedClass, selectedRole, submittedSearch, page, revision]);

    const handleSearchSubmit = event => {
        event.preventDefault();
        updateBrowse({ search: searchQuery.trim(), page: 1 });
        if (submittedSearch === searchQuery.trim() && page === 1) loadBuilds();
    };

    const handleDeleteBuild = async (e, buildId) => {
        e.stopPropagation();
        if (!confirm("Delete this build?")) return;
        const res = await deleteCustomBuild(buildId);
        if (res && res.success) {
            loadBuilds();
        } else {
            alert(res?.error || "Couldn’t delete the build.");
        }
    };

    const openBuildModal = (buildId, tab = "gear") => {
        const next = new URLSearchParams(browse);
        if (tab === "diff") next.set("tab", "diff");
        navigate({ pathname: `/builds/${buildId}`, search: next.toString() }, { state: { fromBuildList: true } });
    };

    return (
        <div className="exchange-page exchange-builds">
            <Navbar />
            
            {/* Header Banner */}
            <header className="exchange-container">
                <div className="exchange-page-heading">
                    <div>

                        <h1>Builds</h1>
                    </div>

                    {user ? (
                        <button
                            onClick={() => setIsCreatorOpen(true)}
                            className="exchange-primary"
                        >
                            <Plus className="size-4" /> Create build
                        </button>
                    ) : (
                        <Link
                            to="/login" state={{ from: location }}
                            className="exchange-secondary"
                        >
                            Sign in to create a build
                        </Link>
                    )}
                </div>
            </header>

            {/* Filter Bar */}
            <main className="exchange-container rb-page-content">
                <div className="rb-build-filters exchange-panel">
                    {/* Search Bar */}
                    <form onSubmit={handleSearchSubmit} className="relative rb-build-search" role="search">
                        <Search className="size-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <input
                            type="text"
                            aria-label="Search builds, sets or authors"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Build, set or author"
                            className="exchange-input"
                        />
                        <button
                            type="submit"
                            className="exchange-primary"
                        >
                            Search
                        </button>
                    </form>

                    {/* Class & Role EsoSelect Custom Dropdowns */}
                    <div className="rb-build-refinements">
                        {/* Class Dropdown */}
                        <div className="flex items-center gap-2">
                            <span>
                                Class
                            </span>
                            <EsoSelect
                                value={selectedClass}
                                onChange={val => updateBrowse({ class: val === "All Classes" ? "" : val, page: 1 })}
                                options={CLASS_OPTIONS}
                                placeholder="Select Class"
                                aria-label="Filter builds by class"
                            />
                        </div>

                        {/* Role Dropdown */}
                        <div className="flex items-center gap-2">
                            <span>
                                Role
                            </span>
                            <EsoSelect
                                value={selectedRole}
                                onChange={val => updateBrowse({ role: val === "All Roles" ? "" : val, page: 1 })}
                                options={ROLE_OPTIONS}
                                placeholder="Select Role"
                                aria-label="Filter builds by role"
                            />
                        </div>
                    </div>
                </div>
            {/* Build Grid */}
            <div>
                {loading ? (
                    <div className="py-24 text-center text-muted-foreground">
                        <RefreshCw className="size-8 animate-spin text-primary mx-auto mb-3" />
                        <p className="text-sm">Loading builds…</p>
                    </div>
                ) : error ? (
                    <div role="alert" className="p-6"><p>Couldn’t load builds.</p>
                        <button className="exchange-secondary mt-3" onClick={loadBuilds}>Retry</button></div>
                ) : builds.length === 0 ? (
                    <div className="py-20 text-center bg-card/50 border border-primary/20 p-8 space-y-3">
                        <h3 className="text-xl text-foreground">No matching builds</h3>
                        <p className="text-sm text-muted-foreground max-w-md mx-auto">
                            Try another name or remove a filter.
                        </p>
                        <button
                            onClick={() => { setSearchQuery(""); updateBrowse({ class: "", role: "", search: "", page: 1 }); }}
                            className="px-4 py-2 bg-secondary hover:bg-secondary text-primary border border-primary/40 text-sm font-bold transition-all inline-block mt-2 cursor-pointer"
                        >
                            Clear filters
                        </button>
                    </div>
                ) : (
                    <div className="rb-build-grid">
                        {builds.map((build) => (
                            <article
                                key={build.id}
                                className="rb-build-card group"
                            >
                                <div>
                                    {/* Card Header Badges */}
                                    <div className="rb-build-meta">
                                        <div className="flex items-center gap-1.5">
                                            {build.is_curated ? (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-bold bg-secondary text-primary border border-primary/40">
                                                    Example
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-bold bg-purple-950/40 text-purple-300 border border-purple-500/40">
                                                    Player build
                                                </span>
                                            )}
                                            <span className={`px-2 py-0.5 text-xs font-semibold border ${ROLE_STYLES[build.role] || "text-gray-300 border-gray-700 bg-gray-900/40"}`}>
                                                {build.role}
                                            </span>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold text-primary">
                                                {build.class}
                                            </span>
                                            {Boolean(user && !build.is_curated && (build.user_id === user.id || user.role === "admin")) && (
                                                <EsoTooltip content={`Delete custom build "${build.title}"`} side="left">
                                                    <button
                                                        onClick={(e) => handleDeleteBuild(e, build.id)}
                                                        className="p-1 text-muted-foreground hover:text-red-400 hover:bg-red-950/50 border border-transparent hover:border-red-500/30 transition-all cursor-pointer"
                                                        aria-label={`Delete ${build.title}`}
                                                    >
                                                        <Trash2 className="size-3.5" />
                                                    </button>
                                                </EsoTooltip>
                                            )}
                                        </div>
                                    </div>

                                    {/* Title & Author */}
                                    <h3 className="font-bold text-lg text-foreground group-hover:text-primary-hover transition-colors mb-1">
                                        <Link to={{ pathname: `/builds/${build.id}`, search: browse.toString() }} state={{ fromBuildList: true }}>{build.title}</Link>
                                    </h3>
                                    {build.author && (
                                        <p className="text-sm text-muted-foreground mb-3">
                                            By <span className="text-foreground font-medium">{build.author}</span>
                                        </p>
                                    )}

                                    {/* Description */}
                                    {build.description && (
                                        <p className="rb-build-description line-clamp-2">
                                            {build.description}
                                        </p>
                                    )}

                                    {/* Sets Preview Pills */}
                                    {build.sets && build.sets.length > 0 && (
                                        <div className="rb-build-sets">
                                            <div>
                                                Key sets
                                            </div>
                                            <ul>
                                                {build.sets.map((s) => (
                                                    <li
                                                        key={s} 
                                                    >
                                                        {s}
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}
                                </div>

                                <div>
                                    {/* Market Availability Bar */}
                                    <div className="rb-build-availability">
                                        <span className="text-muted-foreground">
                                            {build.tradeable_items} tradeable
                                        </span>
                                        <span className="text-muted-foreground">
                                            {build.bop_items} bound
                                        </span>
                                    </div>

                                    {/* Action Buttons */}
                                    <div className="rb-build-actions">
                                        <button
                                            onClick={(e) => { e.stopPropagation(); openBuildModal(build.id, "gear"); }}
                                            className="exchange-secondary"
                                        >
                                            Gear
                                        </button>
                                        <button
                                            onClick={(e) => { e.stopPropagation(); openBuildModal(build.id, "diff"); }}
                                            className="exchange-secondary"
                                        >
                                            Compare
                                        </button>
                                    </div>
                                </div>
                            </article>
                        ))}
                    </div>
                )}
            </div>
            {!error && !loading && total > pageSize && <nav aria-label="Build pages" className="flex items-center justify-between gap-2 py-5">
                <button className="exchange-secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
                <span>Page {page} of {Math.ceil(total / pageSize)}</span>
                <button className="exchange-secondary" disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}>Next</button>
            </nav>}
            </main>

            {/* Modals */}
            {inspectBuildId && (
                <BuildDetailModal
                    key={inspectBuildId + inspectInitialTab}
                    buildId={inspectBuildId}
                    initialTab={inspectInitialTab}
                    onClose={closeBuild}
                    onBuildDeleted={() => {
                        loadBuilds();
                        closeBuild();
                    }}
                />
            )}

            {isCreatorOpen && (
                <BuildCreatorModal
                    onClose={() => setIsCreatorOpen(false)}
                    onBuildCreated={(newId) => {
                        loadBuilds();
                        openBuildModal(newId, "gear");
                    }}
                />
            )}
        </div>
    );
}

export default BuildExplorer;
