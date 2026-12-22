# RoleScout — Agent instructions

## Project context and continuity
RoleScout helps users analyze resumes, discover jobs, match opportunities and prepare applications. Read `IMPLEMENTATION_PROGRESS.md`, existing repository instructions, relevant code and package scripts before changing anything. Inspect `git status --short` and the current diff; preserve user changes. Treat the repository as the source of truth, not prior chat summaries. Update the progress file after meaningful work with decisions, verification, blockers and next steps. Never record secrets.

## Engineering rules
- Make the smallest complete change that solves the actual problem. Reuse existing components, services, types and utilities. Avoid speculative abstractions, new dependencies, duplicate logic and unrelated rewrites.
- Diagnose bugs using evidence before editing; add focused regression tests. Preserve security, validation, error handling, accessibility and concurrency guarantees even when simplifying.
- Follow existing architecture and naming. Inspect package scripts rather than guessing commands. Ask before destructive operations, schema changes with data-loss risk, or major scope expansion.
- Never commit, push, deploy, send application emails, enable billing or make live paid/provider requests without explicit approval. Use mocks or existing stored data for verification. Protect OAuth tokens, resumes and credentials; never log sensitive contents.

## Installed plugins: selective activation
Discover installed skills and read their actual instructions before invoking them. Do not assume skill names, paths or capabilities. Use only the tools relevant to the task; do not run every plugin on every change. If unavailable, report the limitation and use ordinary engineering checks where appropriate.

### Ponytail (Saul Martí)
Apply its simplification principles during implementation. Use the installed code-simplification or complexity-review skill for nontrivial refactors and unnecessarily complicated diffs. Prefer deletion and reuse over new infrastructure. Preserve observable behavior and required safeguards. Do not run a whole-repository audit for a small fix or defer required functionality merely to reduce line count.

### Unslop
Use for significant frontend visual work, not backend fixes. Confirm the installed variant and stack compatibility; the aahil62 upstream workflow targets React + Tailwind. Do not migrate the stack merely to use a plugin. Follow its audit → interview/design lane → retheme workflow: audit without edits, agree on a design direction, obtain approval of `unslop/LANE.md`, then implement in verified passes. Respect its clean/building baseline requirement; if the worktree is dirty, stop before retheming and ask how to preserve pending work. Never reset or stash user changes without approval. Inspect screenshots and contrast/overflow checks after each pass. For minor UI fixes, follow the approved design system without repeating the full workflow.

### Google Elephant-Goldfish Model (EGM)
Use for major architectural decisions, cross-cutting features, risky changes or substantial design documents. Use the installed EGM workflow to clarify requirements, draft a specification, and obtain approval before implementation. Where supported, run independent fresh-context reviewers using the bundled personas and standards. Verify native subagent isolation and repository/artifact access first; never label same-context critique as independent review. If unavailable, explain the blocker and ask before substituting a different review workflow. Respect stage approval gates. Use drift review when important design documents may no longer match code. Skip full EGM for routine fixes. EGM does not replace tests or human review.

EGM artifact directory: docs/egm

## Frontend design direction
Use https://fmhy.net as the visual reference for the upcoming redesign. Inspect its actual typography, palette, spacing and theme behavior before selecting tokens. Aim for content-first minimalism: readable typography, soft neutral surfaces, restrained accents, subtle borders, compact navigation and consistent spacing. Avoid gratuitous gradients, glass effects, excessive badges, nested cards and decorative animation. Preserve horizontal navigation unless the user approves a change. Use centralized tokens and existing components; verify keyboard access, focus states, contrast, responsive layouts and loading/empty/error states. Do not silently choose a new palette or introduce a component library. Keep frontend redesign separate from backend behavior changes.

## Product invariants
Verify current implementation before modifying these reported capabilities:
- Resume analysis preserves successful analysis and user corrections on failure; distinguish employment, internships and projects.
- Profile-driven discovery supports separate target-role queries, junior/internship variants, strict selected locations and suggested-role review.
- Reuse equivalent recent searches as intended; avoid duplicate provider charges. Preserve search-specific results, deduplication, cancellation and progressive updates.
- AI Matches uses stored inventory and refreshes as new results arrive; do not invent listings or match evidence. Preserve explicit experience and seniority constraints.
- Keep Google sign-in separate from Gmail send authorization; require user approval for sending and protect tokens.

## Verification and completion
Run focused tests first, then relevant lint, type checks, builds and integration tests using repository scripts. Run `git diff --check`. For UI changes, start local services when safe and verify actual rendered pages at desktop and mobile widths using available browser tooling; inspect console errors and key interactions. Never claim a browser check or live provider result that was not observed. Use existing fixtures and mocks unless live calls are approved.

Report concisely: what changed, why, tests actually run and outcomes, unverified behavior, blockers, and next action. Keep progress notes current so another agent or account can resume without chat history.

## Plugin references
- Ponytail: https://agentready.co/connectors/ponytail (third-party listing; verify installed skill metadata)
- Unslop: https://github.com/aahil62/unslop
- EGM: https://github.com/google/elephant-goldfish-model/blob/main/docs/codex.md
