# frontend/: the KAIROS site (port 3500)

This is the only frontend. `app/(grain)` holds every page: the overview, Features and About in `(site)`, and the farm pages under `app/(grain)/app`.

- Read first: `../docs/frontend/INSIDE.md` (look), `INSIDE_BUILD.md` (rules), `INSIDE_PAGES.md` (what each page must do), `GRAIN.md` (overview). `INTEGRATION.md` says what the FastAPI backend keeps.
- Where things are: `grain/` overview scenes, header and footer; `inside/<area>/` the farm pages; `inside/kit` shared parts; `components/story` Features and About; `lib/` data, assistant, voice and maps; `app/api` the site's own routes.
- Money is integer paise (`lib/format.ts`). Unknown values show "Not recorded", never 0. No hard-coded data in pages.
- The farm pages open only after signing in (`proxy.ts`). Accounts: `../docs/frontend/ACCOUNTS.md`. Browser checks of farm pages walk in with `scripts/signed-in.mjs`.
- What a person writes belongs to their account: pages go on writing to the browser's storage, `lib/mine/` saves every key named `kairos-` or `kairos.` and brings it back. A page that keeps something new needs only such a key. On an own farm (`useOwnFarm`) nothing of the sample farm may show.
- Words live in `lib/i18n/`, never in a component. Telugu and Hindi for the pages come at the end of the project.
- The browser stays same-origin. `fetch` belongs in `lib/api/client.ts` and `app/api/**` only. Open-Meteo's hosted service is for non-commercial use.
- Commands: `pnpm dev` and `pnpm start` (port 3500), `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`. On a small computer run heavy ones through `node scripts/turn.mjs <command>`.
- Checks in a real browser: `scripts/talk.mjs` (chat with follow-ups), `scripts/call.mjs` (voice call), `scripts/press.mjs` (every button), `scripts/shots.mjs` (pictures), `scripts/book.mjs` (farm book with the backend).
