import { Link } from "react-router-dom";
import { useAuth } from "../features/auth/auth-context";

const actions = [
  { path: "/jobs", title: "Find jobs", description: "Search by role, location, and work preferences." },
  { path: "/recommendations", title: "View recommendations", description: "Explore jobs matched to your profile." },
  { path: "/applications", title: "Track applications", description: "Review saved jobs and manage your pipeline." },
];

export function DashboardPage() {
  const { user } = useAuth();
  return <main id="main-content" tabIndex={-1} className="dashboard">
    <header className="dashboard-welcome">
      <h1>{user?.name ? `Welcome, ${user.name}` : "Dashboard"}</h1>
      <p className="lead">Find your next role and keep track of your progress.</p>
    </header>
    <section aria-labelledby="workspace-heading" className="dashboard-section">
      <h2 id="workspace-heading">Your workspace</h2>
      <div className="dashboard-actions">
        {actions.map(({ path, title, description }) => <Link className="action-tile" key={path} to={path}>
          <strong>{title}</strong><span>{description}</span><span aria-hidden="true">→</span>
        </Link>)}
      </div>
    </section>
    <section className="dashboard-note" aria-labelledby="match-heading">
      <h2 id="match-heading">Improve your matches</h2>
      <p className="muted">Add a resume and update your profile with your skills and preferences.</p>
      <div className="profile-actions"><Link to="/resume">Manage resume</Link><Link to="/profile">Review profile</Link></div>
    </section>
  </main>;
}
