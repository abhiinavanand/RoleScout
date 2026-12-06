import { Link, Outlet } from "react-router-dom";
import { useAuth } from "../features/auth/auth-context";
import "../public.css";

export function PublicLayout() {
  const { user } = useAuth();

  return <div className="public-shell">
    <header className="public-header">
      <div className="public-container public-header-inner">
        <Link className="brand" to="/" aria-label="RoleScout home"><span className="brand-mark">R</span><span>RoleScout</span></Link>
        <nav className="public-nav" aria-label="Public navigation">
          <a href="/#features">Features</a>
          <a href="/#how-it-works">How it works</a>
        </nav>
        <div className="public-header-actions">
          {user ? <Link className="public-text-link" to="/dashboard">Open Dashboard</Link> : <><Link className="public-text-link" to="/login">Sign in</Link><Link className="public-button public-button-small" to="/register">Get started</Link></>}
        </div>
      </div>
    </header>
    <Outlet />
    <footer className="public-footer">
      <div className="public-container public-footer-inner">
        <span>© {new Date().getFullYear()} RoleScout</span>
        <nav aria-label="Legal information"><Link to="/privacy">Privacy policy</Link><Link to="/terms">Terms</Link></nav>
      </div>
    </footer>
  </div>;
}
