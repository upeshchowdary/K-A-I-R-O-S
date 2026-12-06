# frontend/ — KAIROS frontend-only demo (scoped instructions)

- Read `../docs/frontend/REQUIREMENTS_DIGEST.md` and `../docs/frontend/HANDOFF.md` first. The full specs are `../KAIROS_Claude_Code_Frontend_Master_Prompt_FINAL_v2.md` and `../docs/frontend/MASTER_PROMPT_V2.1_PATCH.md`.
- **Frontend only.** Never edit the backend (`../src`, `../tests`, `../scripts`, `../infra`). Never `fetch` an API. Data comes from `lib/demo/*` (typed fixtures); ESLint blocks `fetch`, and the production CSP blocks egress.
- Money is integer paise (`lib/format.ts`). Unknown values show "Not recorded", never 0.
- All user-facing strings live in `lib/i18n/en.ts`. Telugu and Hindi overrides are in `te.ts`/`hi.ts`. Never hard-code UI text.
- Routes, navigation, search and breadcrumbs derive from `lib/route-map.ts`.
- Commands (pnpm):
  - `pnpm dev` (port 3100), `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm e2e`
  - `node scripts/contrast.mjs` (token contrast)
  - `node scripts/shoot.mjs <out> <WxH,...> <urls>` (screenshots)
- Asset pipeline: `asset-pipeline/blender/` (procedural world; native renders go to `../artifacts/frontend/renders/masters`) and `asset-pipeline/geo/build-geo.mjs` (field geometry → `lib/demo/geo.generated.ts`).
