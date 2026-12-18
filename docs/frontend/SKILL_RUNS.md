# Skill Runs Ledger

| Date | Skill (version/commit) | Invocation / procedure | Input scope | Output | Accepted / rejected |
|---|---|---|---|---|---|
| 2026-12-07 | UI/UX Pro Max (10c9400) | `python -I scripts/search.py "<brief>" --design-system -p KAIROS`, plus `--domain typography/chart/ux` queries | KAIROS brief (no repo content) | `artifacts/frontend/research/uupm_*.txt` | See RESEARCH.md: checklist and earth-green/gold idea accepted; social-proof pattern, saturated palette, Fira pairing and oversized radii rejected |
| 2026-12-07 | frontend-design (plugin 1.1.1) + Taste (952435f, references only) | Manual procedure: 3 distinct static compositions (A Field Notebook / B Forest Cinema / C Precise Instrument), plus hybrid D, using the real logo and real copy, shot at 1440 and 390 | `frontend/design/candidates/index.html` | `artifacts/frontend/screens/fe01-candidates/` | A selected. B, C and D rejected with reasons in DESIGN.md. Taste's anti-template checks were applied by hand (its gate script was not installed) |
| 2026-12-07 | Vercel react-best-practices (5a37a63) | Applied while writing the shell: no setState in effects (render-phase reset), `useSyncExternalStore` for hydration and media queries, per-icon lucide imports, client islands only where interactive | `components/layout/*`, `lib/store.ts` | ESLint (react-compiler rules) is clean | — |
| — | Impeccable (2c8eadf, no launcher) | Scheduled: critique pass 1 after FE-03 features, pass 2 after FE-05, pass 3 final | — | — | Launcher rejected (it downloads a binary); the documented fallback path is used |
| — | GSAP skills (aed9cfd), Emil skills (f2a50de) | Scheduled for FE-05 (story) and FE-06 (interaction polish) | — | — | — |
