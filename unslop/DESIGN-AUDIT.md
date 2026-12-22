# RoleScout design audit — 2026-12-13

Scope: source review of the frontend; live visual review of the public landing and login pages at 375, 768, 1024 and 1440px. Protected pages were reviewed from source and the recorded implementation checkpoint, but were not visually rechecked in an authenticated session. This is a scoped audit, not a full product accessibility certification.

## Reference verified

FMHY's live dark theme uses Inter, 16px body text with 24px line height, `#1A1A1A` page background, `#171717` alternate background, `#202127` soft surface, `#2e2e32` divider, and `hsl(207, 65%, 68%)` default brand color. Its navigation links are 14px/500 with 12px horizontal padding. Its repository's VitePress theme has persistent light, dark and AMOLED handling and configurable color palettes. The proposed periwinkle is a RoleScout adaptation of FMHY's alternate blue-violet palette, not FMHY's default accent.

Sources: https://fmhy.net/ ; https://github.com/fmhy/edit/blob/main/docs/.vitepress/theme/style.scss ; https://github.com/fmhy/edit/blob/main/docs/.vitepress/theme/utils/colors.ts ; https://github.com/fmhy/edit/blob/main/docs/.vitepress/theme/themes/themeHandler.ts

## Score

Unslop checklist: **23 passes / 26 applicable = 88%** for the inspected public and authentication surfaces. Four items are N/A or unverified. Source scan: 55 files, no deterministic slop tells. Token-pair contrast calculations: primary text 15.27:1, muted text 8.08:1, accent text 8.29:1 on dark background. These are token-pair checks, not exhaustive rendered contrast checks.

| Category | Result | Evidence |
| --- | --- | --- |
| Typography | 4/5; T2 N/A | T1/T3/T4 pass: Inter 400/500, 14px body at 1.65, negative heading tracking in `theme.css`. T5 fails: public hero 40–64px while application h1 is 25–30px and controls are 12px; hierarchy is not a documented common scale. T2 N/A: the requested lane intentionally uses one font family. |
| Spacing | 2/3 | S1/S2 pass: no arbitrary Tailwind spacing flags; hero and content sections have different rhythm. S3 fails: at 375px the public header CTA is 34px high and login submit is 36px high. |
| Color | 5/5 | C1/C2 pass: named tokens and one selected accent. C3 passes for sampled dark token pairs. C4 pass: near-black/near-white except intentional AMOLED background. C5 pass: labeled states in inspected components. |
| Surfaces | 2/2; R1 N/A | R2/R3 pass: no broad shadows or border-shadow-ring stacks. R1 N/A: restrained uniform 6px radius matches the requested minimal lane. |
| Icons/imagery | 3/3 | I1/I2/I3 pass for inspected pages: no mixed icon library, emoji UI icons or stock imagery. |
| Motion | 4/4 | M1/M2/M3/M4 pass: restrained property transitions, reduced-motion rule, hover and global focus-visible rule in `styles.css`/`theme.css`. |
| States/robustness | 2/2; X1 unverified | X2 pass: no page overflow at all four widths. X3 pass: visible labels on login form. X1 not scored because authenticated fetch states were not visually exercised. |
| Layout | 1/2; L4 N/A; L2 pass | L1 pass: left-aligned hero rather than centered icon-card template. L2 pass: varied section composition. L3 fails: six equal-weight feature blocks on the landing page. L4 N/A: deliberate lack of texture follows the user's minimal design preference. |

## Additional finding outside the checklist

The largest maintainability risk is CSS ownership. `styles.css` contains compressed, repeated component selectors; `theme.css` is a later broad override layer; `public.css` adds a third styling surface. For example `.dashboard`, `.panel`, `.primary-button` and `.eyebrow` appear in both `styles.css` and `theme.css`. The resulting cascade makes future page-level adjustments difficult to predict. `theme.css` and appearance code are currently untracked work and must be preserved.

## Top fixes by impact

1. Consolidate shared tokens and component rules without adding another CSS override layer; retain existing appearance state. (T5, maintainability)
2. Raise mobile interactive targets to at least 44px while keeping desktop density. (S3)
3. Apply a documented type and spacing scale across the authenticated pages; favor FMHY's readable body rhythm. (T5)
4. Give the landing feature section clearer hierarchy through spacing and dividers rather than six equal blocks. (L3)
5. Verify authenticated states and rendered contrast in all three themes, then address only observed failures. (X1, C3)

## Evidence

Screenshots: `unslop/screenshots/landing-{375,768,1024,1440}.png`. Login was inspected at 375px; no screenshot file was saved. Playwright is not installed in this project, so the bundled Unslop screenshot and contrast scripts could not run. Browser screenshots, DOM measurements and token-pair contrast were used instead. No source code was changed for this audit.
