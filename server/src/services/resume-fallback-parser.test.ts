import { describe, expect, it } from "vitest";
import { parseResumeDeterministically } from "./resume-fallback-parser.js";

describe("deterministic resume parser", () => {
  it("recognizes an internship role in a pipe separated heading", () => {
    const source = ["Experience", "Backend Intern | Example Labs | Jan 2023 - Dec 2023", "Built Python services and Docker containers.", "Projects", "Deployment toolkit | Kubernetes"].join("\n");
    const profile = parseResumeDeterministically(source);
    expect(profile.experience[0]).toMatchObject({
      role: "Backend Intern", company: "Example Labs", kind: "internship",
      startDate: "Jan 2023", endDate: "Dec 2023",
      responsibilities: ["Built Python services and Docker containers."],
    });
    expect(source).toContain(profile.experience[0].evidence);
  });
  it("extracts obvious contact details, skills, and links without AI", () => {
    const profile = parseResumeDeterministically(`Ada Lovelace
Senior Node.js Engineer
ada@example.com
+1 555 123 4567
Skills: ReactJS, Postgres, TypeScript
https://github.com/ada`);

    expect(profile.email).toBe("ada@example.com");
    expect(profile.skills).toEqual(["TypeScript", "React", "Node.js", "PostgreSQL"]);
    expect(profile.links).toEqual([{ label: "GitHub", url: "https://github.com/ada" }]);
  });
  it("keeps internship evidence separate from personal projects", () => {
    const source = ["Experience", "Acme Feb. 2024 – Jun. 2024", "Backend Intern", "– Built REST APIs with Node.js", "Projects", "Job Tracker | TypeScript, React", "– Built a dashboard for saved jobs", "Portfolio | JavaScript", "– Created a portfolio site", "Education", "University"].join("\n");
    const profile = parseResumeDeterministically(source);
    expect(profile.experience).toHaveLength(1);
    expect(profile.experience[0]).toMatchObject({ company: "Acme", role: "Backend Intern", kind: "internship", startDate: "Feb. 2024", endDate: "Jun. 2024", responsibilities: ["Built REST APIs with Node.js"] });
    expect(source).toContain(profile.experience[0].evidence);
    expect(profile.projects.map((project) => project.name)).toEqual(["Job Tracker", "Portfolio"]);
    expect(profile.projects[0].technologies).toEqual(["TypeScript", "React"]);
  });

  it("extracts compact inline internship, project and education without inventing details", () => {
    const source = [
      "Backend and DevOps Developer",
      "Internship: Platform Engineering Intern, Example Labs, June 2025 to August 2025. Built a CI pipeline with GitHub Actions and Docker.",
      "Personal project: Deployment Dashboard, 2024. Built a Node.js service backed by PostgreSQL.",
      "Education: B.Tech in Computer Science, Example University, 2025.",
    ].join("\n");
    const profile = parseResumeDeterministically(source);
    expect(profile.experience).toHaveLength(1);
    expect(profile.experience[0]).toMatchObject({ role: "Platform Engineering Intern", company: "Example Labs", kind: "internship", startDate: "June 2025", endDate: "August 2025", responsibilities: ["Built a CI pipeline with GitHub Actions and Docker."] });
    expect(profile.skills).toContain("GitHub Actions");
    expect(profile.projects).toHaveLength(1);
    expect(profile.projects[0]).toMatchObject({ name: "Deployment Dashboard", startDate: "2024", endDate: "", technologies: ["Node.js", "PostgreSQL"] });
    expect(profile.education).toHaveLength(1);
    expect(profile.education[0]).toMatchObject({ degree: "B.Tech in Computer Science", institution: "Example University", endDate: "2025" });
    for (const item of [...profile.experience, ...profile.projects, ...profile.education]) expect(source).toContain(item.evidence);
  });

  it("keeps unsupported compact fields empty and does not turn project work into employment", () => {
    const source = ["Project: Release Monitor. Built dashboards.", "Employment: Software Engineer, Example Co, Jan 2024–Present. Maintained APIs.", "Education: University only"].join("\n");
    const profile = parseResumeDeterministically(source);
    expect(profile.projects).toMatchObject([{ name: "Release Monitor", description: "Built dashboards." }]);
    expect(profile.experience).toMatchObject([{ role: "Software Engineer", company: "Example Co", startDate: "Jan 2024", endDate: "Present", kind: "professional" }]);
    expect(profile.education).toEqual([]);
  });

  it("reads a separated education section without guessing an unlisted field", () => {
    const source = ["Education", "B.Sc Computer Science | Example University | 2024", "M.Tech Computer Science", "Skills", "Python"].join("\n");
    const profile = parseResumeDeterministically(source);
    expect(profile.education).toMatchObject([
      { degree: "B.Sc Computer Science", institution: "Example University", endDate: "2024", field: "" },
      { degree: "M.Tech Computer Science", institution: "", endDate: "", field: "" },
    ]);
    expect(source).toContain(profile.education[0].evidence);
  });
});
