import type { Recommendation } from "../api/jobs";
import { Link } from "react-router-dom";

export function RecommendationCard({ recommendation }: { recommendation: Recommendation }) {
  const { job, match } = recommendation;
  return <Link className="recommendation-row" to={`/jobs/${job.id}`}>
    <span className="recommendation-copy"><strong>{job.title}</strong><small>{job.companyName} · {job.location ?? "Location not listed"}</small></span>
    <span className="recommendation-score">{match.score}% <span>overall</span></span>
  </Link>;
}
