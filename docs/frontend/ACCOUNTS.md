# Accounts: signing in to KAIROS (2026-12-28)

The owner asked for sign in and sign up with Google or email, a forgotten password by a code sent to the email, and a page unlike any other.
The same day the open demo buttons were removed from the site: the farm pages (`/app/...`) open only after signing in, or with **Try the demo** on the
sign-in page, which the owner asked for next: one press, no email. The demo pass (`lib/auth/demo.ts`) is a mark in the browser for seven days, makes no
account, needs no database, and also works on a copy where accounts are not set up. No route may take it as proof of who somebody is.

## The page
The sheet from the opening scene writes in real paddy. It greets, says how strong a password is, writes each digit of the emailed code as it is
typed, says "Come in", and a wind takes the grain. A hand moves the grain aside, a key pressed makes it jump, a mistake tugs the sheet once.

- `account/scene/letters.ts` finds where grains lie to write a letter; `cloth.ts` moves them (each is a body with a place to be) and draws them with `grain/lib/grains.ts`. When nothing moves, nothing is drawn.
- `account/Room.tsx` stays while the forms change, so grain rearranges instead of starting again.
- Less motion asked for: the words are simply there. No WebGL: the same words in white letters. Everything on the sheet is also said on the paper.
- Measured on Intel UHD at 1440 x 900: half of all frames within 16 ms, 90 % within 50 ms while 4,200 grains fall.

## The rules (`lib/auth/options.ts`, on Better Auth)
- A username, an email and a password open an account, and the visitor is in at once (owner, 2026-12-28: no code by email for this). The username is a name to show; signing in uses the email.
- Because of that nobody has proved the email. So Google does not join an account made with a password until its owner has chosen a new password by code, which proves it.
- A forgotten password needs the six digit code from the email. It lives ten minutes, works once, ends after five wrong tries and is stored only as a hash.
- A new password signs out every other device. A session lasts 30 days.
- Asking for a new password gives the same answer for known and unknown addresses. Signing up with a known address says that it has an account.
- Limits per minute and address: 12 sign-ins, 6 sign-ups, 6 codes. They are kept in the database.
- `proxy.ts` looks only for the session cookie, so farm pages stay static. They hold no account's data. **A route that gives out somebody's data must ask `authFor(host)` for the session itself.**
- The farm's book is still on the device and does not follow the account yet. The account menu says so.

## Where accounts are kept
- On the owner's computer, with nothing set: `frontend/.data/accounts.sqlite` (not in Git), and codes are printed in the window the site was started from. `AUTH_SECRET` comes from the root `.env`.
- Online: Postgres. Without `AUTH_DATABASE_URL` an online copy keeps no accounts.

## Setting it up online (the owner's own accounts are needed)
1. **Database.** Once, with the owner's login of the Neon project: `ADMIN_DATABASE_URL=... node scripts/auth/setup.mjs` from `frontend`. It makes a login that sees only its own tables and writes the address into `~/.kairos-local/auth-database-url`. That is `AUTH_DATABASE_URL`.
2. **Google.** Google Cloud console, APIs and services, Credentials, OAuth client ID, Web application. Authorised redirect addresses: `https://kairos-farm.vercel.app/api/auth/callback/google` and `http://localhost:3500/api/auth/callback/google`. That gives `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Then publish the consent screen, or only listed test users can sign in.
3. **Mail**, only for forgotten passwords; without it the link is not shown. Any mail account with SMTP. A Gmail account with 2-step verification and an app password is free: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER` the address, `SMTP_PASS` the app password.
4. Put them into Vercel with a new `AUTH_SECRET`, then deploy. Only `AUTH_SECRET` and `AUTH_DATABASE_URL` are needed to sign up and in with an email. For the owner's computer, put 2 and 3 into the root `.env`.

## Checks
`tests/unit/auth-*.test.ts` (the rules against a real database), `tests/e2e/account.spec.ts` (pages, axe).
