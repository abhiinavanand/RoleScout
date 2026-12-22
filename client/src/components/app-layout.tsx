import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../features/auth/auth-context";
import { useQuery } from "@tanstack/react-query";
import { NotificationBell } from "../features/notifications/notification-centre";
import * as jobsApi from "../api/jobs";
import { savedDiscoverSearch, searchParamsForHistory } from "../features/jobs/discover-session";

const primaryLinks = [
  { to: "/dashboard", label: "Overview" },
  { to: "/jobs", label: "Discover" },
  { to: "/recommendations", label: "AI Matches" },
  { to: "/resume", label: "Resume" },
  { to: "/applications", label: "Applications" },
  { to: "/analytics", label: "Analytics" },
];
const secondaryLinks = [
  { to: "/profile", label: "Profile" },
  { to: "/searches", label: "Search history" },
  { to: "/settings", label: "Settings" },
];

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const route = useLocation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const accountMenuRef = useRef<HTMLDetailsElement>(null);
  const [completedSearchId, setCompletedSearchId] = useState<string | null>(null);
  const previousStatuses = useRef<Map<string, string> | null>(null);
  const searches = useQuery({
    queryKey: ["searches", user?.id], queryFn: jobsApi.listSearches, enabled: Boolean(user),
    refetchInterval: (state) => state.state.data?.searches.some((search) => ["PENDING", "PROCESSING"].includes(search.processingStatus)) ? 4000 : 15000,
  });
  const activeSearches = searches.data?.searches.filter((search) => ["PENDING", "PROCESSING"].includes(search.processingStatus)) ?? [];
  const activeSearch = activeSearches[0];
  useEffect(() => { previousStatuses.current = null; setCompletedSearchId(null); }, [user?.id]);
  useEffect(() => {
    if (!searches.data) return;
    const current = new Map(searches.data.searches.map((search) => [search.id, search.processingStatus]));
    if (previousStatuses.current && route.pathname !== "/jobs") {
      const completed = searches.data.searches.find((search) => ["PENDING", "PROCESSING"].includes(previousStatuses.current?.get(search.id) ?? "") && search.processingStatus === "COMPLETED");
      if (completed) setCompletedSearchId(completed.id);
    }
    previousStatuses.current = current;
  }, [searches.data, route.pathname]);
  const searchHref = (id: string) => {
    if (user && new URLSearchParams(savedDiscoverSearch(user.id) ?? "").get("searchId") === id) return `/jobs?${savedDiscoverSearch(user.id)}`;
    const search = searches.data?.searches.find((item) => item.id === id);
    if (!search) return `/jobs?searchId=${encodeURIComponent(id)}`;
    const params = searchParamsForHistory(search);
    params.set("searchId", id);
    return `/jobs?${params.toString()}`;
  };
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if (event.key === "Escape") setPaletteOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  async function handleLogout() { await logout(); navigate("/login"); }
  const paletteLinks = [...primaryLinks, ...secondaryLinks].filter((link) => link.label.toLowerCase().includes(paletteQuery.toLowerCase()));
  return <div className="app-shell">
    <header className="site-header">
      <div className="header-inner">
        <Link className="brand" to="/dashboard" aria-label="RoleScout overview"><span className="brand-mark">R</span><span>RoleScout</span></Link>
        <nav className="primary-nav" aria-label="Primary navigation">{primaryLinks.map((link) => <NavLink key={link.to} to={link.to} className={({ isActive }) => isActive ? "active" : ""}>{link.label}</NavLink>)}</nav>
        <div className="header-tools"><button className="command-trigger" type="button" onClick={() => { setPaletteQuery(""); setPaletteOpen(true); }} aria-label="Open command palette">Search <kbd>⌘ K</kbd></button><NotificationBell /><details className="account-menu" ref={accountMenuRef}><summary aria-label="Account menu"><span className="avatar">{user?.name?.charAt(0).toUpperCase() ?? "U"}</span><span className="account-name">{user?.name}</span><span aria-hidden="true">⌄</span></summary><div className="account-popover"><p>{user?.email}</p>{secondaryLinks.map((link) => <Link key={link.to} to={link.to} onClick={() => { if (accountMenuRef.current) accountMenuRef.current.open = false; }}>{link.label}</Link>)}<button type="button" onClick={handleLogout}>Log out</button></div></details></div>
      </div>
    </header>
    {(activeSearch || completedSearchId) && route.pathname !== "/jobs" && <div className="global-search-activity" role="status" aria-live="polite">{activeSearch ? <Link to={searchHref(activeSearch.id)}>{activeSearches.length === 1 ? "Search running" : `${activeSearches.length} searches running`} · {activeSearch.resultCount} jobs found · View progress</Link> : <Link to={searchHref(completedSearchId ?? "")} onClick={() => setCompletedSearchId(null)}>Search complete · View results</Link>}{completedSearchId && !activeSearch && <button type="button" aria-label="Dismiss search notification" onClick={() => setCompletedSearchId(null)}>×</button>}</div>}
    <Outlet />
    {paletteOpen && <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setPaletteOpen(false); }}><div className="command-dialog" role="dialog" aria-modal="true" aria-label="Navigate RoleScout"><input autoFocus aria-label="Search pages" placeholder="Go to a page..." value={paletteQuery} onChange={(event) => setPaletteQuery(event.target.value)} /> <div className="command-results">{paletteLinks.length ? paletteLinks.map((link) => <Link key={link.to} to={link.to} onClick={() => setPaletteOpen(false)}>{link.label}<span>↗</span></Link>) : <p className="muted">No pages found.</p>}</div></div></div>}
  </div>;
}
