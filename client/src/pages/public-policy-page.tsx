import { Link } from "react-router-dom";

export function PublicPolicyPage({ kind }: { kind: "privacy" | "terms" }) {
  const privacy = kind === "privacy";
  return <main className="public-policy public-container" id="main-content">
    <Link className="public-back-link" to="/">← Back to RoleScout</Link>
    <p className="public-kicker">Draft for review</p>
    <h1>{privacy ? "Privacy policy" : "Terms of use"}</h1>
    <p className="public-policy-notice" role="note">This is a draft policy for the RoleScout MVP. It requires legal and product review before production use.</p>
    {privacy ? <div className="public-policy-copy">
      <section><h2>Information RoleScout uses</h2><p>RoleScout uses account information, uploaded resumes, profile corrections, job searches, saved roles and application activity to provide its features. A connected Google account is optional.</p></section>
      <section><h2>External services</h2><p>Configured job providers receive search criteria. When AI analysis or drafting is requested, the relevant resume or application facts may be sent to the configured AI provider. Connecting Gmail grants a separate send-only permission; RoleScout sends an application email only after explicit confirmation.</p></section>
      <section><h2>Storage and control</h2><p>OAuth tokens are stored encrypted on the server. You can disconnect Gmail in Settings and edit your candidate profile. Retention periods, deletion procedures, support contact and production hosting details must be finalized before launch.</p></section>
    </div> : <div className="public-policy-copy">
      <section><h2>Using RoleScout</h2><p>RoleScout helps you discover jobs, review matching information and track applications. Check job details and your application materials before relying on them or sending them.</p></section>
      <section><h2>Third-party services</h2><p>Job listings, AI analysis and optional Google services depend on their respective providers. Availability and accuracy can vary. Email application support is limited to verified employer contacts and requires your explicit confirmation.</p></section>
      <section><h2>Before production launch</h2><p>These terms are a draft. Service operator details, acceptable-use rules, liability terms, contact information and applicable legal provisions require review before public production use.</p></section>
    </div>}
  </main>;
}
