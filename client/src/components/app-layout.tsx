import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../features/auth/auth-context";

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
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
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
        <div className="header-tools"><button className="command-trigger" type="button" onClick={() => { setPaletteQuery(""); setPaletteOpen(true); }} aria-label="Open command palette">Search <kbd>⌘ K</kbd></button><details className="account-menu"><summary aria-label="Account menu"><span className="avatar">{user?.name?.charAt(0).toUpperCase() ?? "U"}</span><span className="account-name">{user?.name}</span><span aria-hidden="true">⌄</span></summary><div className="account-popover"><p>{user?.email}</p>{secondaryLinks.map((link) => <Link key={link.to} to={link.to}>{link.label}</Link>)}<button type="button" onClick={handleLogout}>Log out</button></div></details></div>
      </div>
    </header>
    <Outlet />
    {paletteOpen && <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setPaletteOpen(false); }}><div className="command-dialog" role="dialog" aria-modal="true" aria-label="Navigate RoleScout"><input autoFocus aria-label="Search pages" placeholder="Go to a page..." value={paletteQuery} onChange={(event) => setPaletteQuery(event.target.value)} /> <div className="command-results">{paletteLinks.length ? paletteLinks.map((link) => <Link key={link.to} to={link.to} onClick={() => setPaletteOpen(false)}>{link.label}<span>↗</span></Link>) : <p className="muted">No pages found.</p>}</div></div></div>}
  </div>;
}
