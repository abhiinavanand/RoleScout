import { describe, expect, it } from "vitest";
import { parseResumeDeterministically } from "./resume-fallback-parser.js";

describe("deterministic resume parser", () => {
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
});
