import { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../features/auth/auth-context";

const workspaceLinks = [
  ["/dashboard", "Dashboard"],
  ["/jobs", "Jobs"],
  ["/recommendations", "Recommendations"],
  ["/applications", "Applications"],
  ["/analytics", "Analytics"],
  ["/searches", "Search history"],
];
const profileLinks = [["/resume", "Resume"], ["/profile", "Profile"]];

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);

  async function handleLogout() {
    setSigningOut(true);
    setSignOutError(false);
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch {
      setSignOutError(true);
    } finally {
      setSigningOut(false);
    }
  }

  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <aside className="sidebar">
      <Link className="brand" to="/dashboard" onClick={() => setMenuOpen(false)}><span className="brand-mark" aria-hidden="true">R</span>RoleScout</Link>
      <button className="secondary-button nav-toggle" type="button" aria-controls="site-nav" aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}>Menu</button>
      <nav id="site-nav" className="site-nav" aria-label="Main navigation" data-open={menuOpen}>
        {workspaceLinks.map(([path, label]) => <NavLink key={path} to={path} onClick={() => setMenuOpen(false)}>{label}</NavLink>)}
        {profileLinks.map(([path, label]) => <NavLink key={path} to={path} onClick={() => setMenuOpen(false)}>{label}</NavLink>)}
      </nav>
      <div className="sidebar-footer">
        <span>{user?.name}</span>
        <button className="button-link" onClick={() => void handleLogout()} disabled={signingOut}>
          {signingOut ? "Signing out…" : "Log out"}
        </button>
        {signOutError && <p className="form-error" role="alert">Couldn’t log out. Try again.</p>}
      </div>
    </aside>
    <Outlet />
  </div>;
}
