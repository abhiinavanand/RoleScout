import { Link } from "react-router-dom";
import { useAuth } from "../features/auth/auth-context";

const features = [
  { number: "01", title: "AI resume intelligence", description: "Turn a resume into a structured profile of skills, experience and projects that you can review and correct." },
  { number: "02", title: "Multi-source discovery", description: "Search across the job sources you have configured, with clear source labels and search history." },
  { number: "03", title: "Explainable matches", description: "See a deterministic compatibility score, supporting skills and requirements that remain unknown." },
  { number: "04", title: "Worldwide locations", description: "Explore cities and regions around the world, search remotely or enter a custom location." },
  { number: "05", title: "AI-assisted applications", description: "Prepare grounded application drafts for review. Email sending requires a verified employer contact and your confirmation." },
  { number: "06", title: "Application tracking", description: "Keep saved roles, application status and recent activity together as your search moves forward." },
];

const steps = [
  { number: "01", title: "Upload resume", description: "Add your resume and review the extracted facts." },
  { number: "02", title: "Discover jobs", description: "Search by role, location and available sources." },
  { number: "03", title: "Match", description: "Compare your profile with job requirements." },
  { number: "04", title: "Review and apply", description: "Save roles, prepare materials and track applications." },
];

export function LandingPage() {
  const { user } = useAuth();
  const action = user ? "/dashboard" : "/register";
  const actionLabel = user ? "Open Dashboard" : "Get started";

  return <main id="main-content">
    <section className="public-hero public-container" aria-labelledby="hero-title">
      <p className="public-kicker">A clearer way to search</p>
      <h1 id="hero-title">Your next role.<br /><span>Intelligently matched.</span></h1>
      <p className="public-hero-copy">RoleScout brings resume understanding, job discovery, explainable matching and application tracking into one focused workspace.</p>
      <div className="public-hero-actions"><Link className="public-button" to={action}>{actionLabel}<span aria-hidden="true">↗</span></Link><a className="public-secondary-link" href="#how-it-works">See how it works <span aria-hidden="true">↓</span></a></div>
      <div className="public-preview" aria-label="Illustrative RoleScout product preview">
        <div className="public-preview-top"><div className="public-preview-brand"><span className="brand-mark">R</span><span>RoleScout</span></div><span>Illustrative preview · no live job data</span></div>
        <div className="public-preview-body">
          <div className="public-preview-side"><span className="public-preview-side-active">Overview</span><span>Discover</span><span>AI Matches</span><span>Resume</span><span>Applications</span></div>
          <div className="public-preview-content"><div className="public-preview-heading"><div><small>Your workspace</small><strong>Discover roles that fit</strong></div><span className="public-preview-state">Resume reviewed</span></div>
            <div className="public-preview-search"><span>Frontend engineer</span><span>India · Remote</span><span className="public-preview-search-action">Search jobs</span></div>
            <div className="public-preview-list"><div className="public-preview-list-heading"><span>Example match</span><span>Compatibility</span></div><div className="public-preview-job"><div><strong>Frontend Engineer</strong><span>Example employer · Bengaluru or remote</span></div><span className="public-preview-fit">Skills aligned</span></div><div className="public-preview-evidence"><span>React</span><span>TypeScript</span><span>Experience to review</span></div></div>
          </div>
        </div>
      </div>
    </section>

    <section className="public-section public-container" id="features" aria-labelledby="features-title"><div className="public-section-heading"><p className="public-kicker">The workspace</p><h2 id="features-title">Make every step more informed.</h2><p>From the first search to a reviewed application, keep the important details in view.</p></div><div className="public-feature-grid">{features.map((feature) => <article className="public-feature" key={feature.number}><span className="public-feature-number">{feature.number}</span><h3>{feature.title}</h3><p>{feature.description}</p></article>)}</div><p className="public-feature-note">Provider coverage depends on configuration. Google sign-in and Gmail sending require their integrations to be connected and verified.</p></section>

    <section className="public-section public-how" id="how-it-works" aria-labelledby="how-title"><div className="public-container"><div className="public-section-heading"><p className="public-kicker">How it works</p><h2 id="how-title">A thoughtful path from resume to application.</h2></div><ol className="public-steps">{steps.map((step) => <li key={step.number}><span>{step.number}</span><div><h3>{step.title}</h3><p>{step.description}</p></div></li>)}</ol></div></section>

    <section className="public-final-cta public-container" aria-labelledby="cta-title"><p className="public-kicker">Ready when you are</p><h2 id="cta-title">Find a role worth your time.</h2><p>Build your profile, discover opportunities and make each application count.</p><Link className="public-button" to={action}>{actionLabel}<span aria-hidden="true">↗</span></Link></section>
  </main>;
}
