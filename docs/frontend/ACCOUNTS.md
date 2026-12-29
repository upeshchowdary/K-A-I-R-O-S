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
- **Continue with Google** (owner, 2026-12-29; `lib/auth/google.ts`). An email that has an account goes straight in, whichever way the account was made. A new email goes to "One last step" (`/sign-up?google=1`) and gets its account only after a username and a password were chosen; until then Google's answer waits 15 minutes in a sealed cookie.
- Signing up with a password proves no email, so a stranger could open an account in somebody's name and wait. The first time Google opens an account whose email was never proved, its old password and its other sessions therefore end; Forgot password sets a new one. An account whose email was proved (by Google or by a code) keeps both.
- A forgotten password needs the six digit code from the email. It lives ten minutes, works once, ends after five wrong tries and is stored only as a hash.
- A new password signs out every other device. A session lasts 30 days.
- Asking for a new password gives the same answer for known and unknown addresses. Signing up with a known address says that it has an account.
- Limits per network address: 20 sign-ins, 20 sign-ups, 6 codes, 6 deletions; the count starts again after a minute without a try. Asking who is signed in is not limited, because a whole village can share one address. They are kept in the database. One email can be sent ten codes a day, whoever asks (2026-12-28): each code allows five guesses, so without this a patient stranger could try thousands.
- The commonest passwords ("password", "12345678") are refused; how good any other is, the page only says.
- Doors no page uses are shut (`disabledPaths`). A page that needs one, such as changing the name, must open it there. The address of the Google photo is not kept.
- **Deleting the account** (2026-12-29, `inside/help/Leave.tsx`, on My data): the password is asked again; an account without one needs a Google sign-in of the last ten minutes. The user, sessions, password, saved things, photos and notes about codes go in one step (foreign keys, `databaseHooks.user.delete`), and this browser forgets it without setting anything aside. Another device that was not signed out keeps its local copy until somebody else signs in there.
- The database drops waiting connections when it sleeps; `server.ts` listens for that, or the program would end.
- `proxy.ts` looks only for the session cookie, so farm pages stay static. They hold no account's data. **A route that gives out somebody's data must ask `authFor(host)` for the session itself.**

## Everybody has their own (2026-12-28, owner: "all user should have there own data")
Pages write to the browser's storage as before; `lib/mine/device.ts` keeps that and the account the same.
- The browser holds one person's things at a time. Before somebody else comes in it is emptied; what was not saved yet is set aside under its owner's name and joined in when they return. The demo's own notes are set aside the same way.
- Changes go up about every two and a half seconds, and when the page is left. Another device's changes come in on opening, on return to the window, and once a minute.
- Each saved thing carries a number. A device that is behind is refused, gets the newer copy and joins the two entry by entry (`lib/mine/merge.ts`): both sides' new entries stay; if both changed the same value, the device in the hand wins.
- The server takes the person from the session only. The page also says whose things it holds; if somebody else has signed in meanwhile, nothing is given or taken.
- Limits: 1 MB for one thing, 2 MB together, 2 MB a photo, 40 MB and 1000 photos. A browser keeps about five million letters for a site and holds everything twice (as it is, and as the server had it), so an account with 3 MB could no longer be opened anywhere: do not raise the 2. What makes a full account smaller is always accepted.
- An account that is full can still be left: what did not fit is set aside on the device under its owner's name.
- Opened without a signal, the page asks again who is signed in when the signal is back, and says "Waiting for the signal" until then.
- A new account starts with an empty farm. If the demo on that device holds fields or entries of the visitor's own, it asks once whether to bring them along.
- On an own farm no page and no answer of the assistant shows the sample's money, stock, slips, bills, shops or groups.
- `tests/unit/mine.test.ts`, `mine-words.test.ts`, `tests/e2e/mine.spec.ts` (two people on one computer, one person on two devices, a new farmer's pages).

## Where accounts are kept
- On the owner's computer, with nothing set: `frontend/.data/accounts.sqlite` (not in Git), and codes are printed in the window the site was started from. `AUTH_SECRET` comes from the root `.env`.
- Online: Postgres. Without `AUTH_DATABASE_URL` an online copy keeps no accounts.

## Setting it up online (the owner's own accounts are needed)
1. **Database.** Once, with the owner's login of the Neon project: `ADMIN_DATABASE_URL=... node scripts/auth/setup.mjs` from `frontend`. It makes a login that sees only its own tables and writes the address into `~/.kairos-local/auth-database-url`. That is `AUTH_DATABASE_URL`.
2. **Google.** Google Cloud console, APIs and services, Credentials, OAuth client ID, Web application. Authorised redirect addresses: `https://kairos-farm.vercel.app/api/auth/callback/google` and `http://localhost:3500/api/auth/callback/google`. That gives `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Then publish the consent screen, or only listed test users can sign in.
3. **Mail**, only for forgotten passwords; without it the link is not shown. Any mail account with SMTP. A Gmail account with 2-step verification and an app password is free: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER` the address, `SMTP_PASS` the app password.
4. Put them into Vercel with a new `AUTH_SECRET`, then deploy. Only `AUTH_SECRET` and `AUTH_DATABASE_URL` are needed to sign up and in with an email. For the owner's computer, put 2 and 3 into the root `.env`.

## What we tell people (2026-12-29)
`/privacy` (`components/story/PrivacyPage.tsx`, words in `lib/i18n/privacy.ts`) says what is kept, where, which outside service gets what, and how to delete it. Google asks for this address before it publishes the sign-in. It describes the code as it is: a new service or a new thing kept needs a new line there. It names no contact yet; the owner has to choose one.

## Checks
`tests/unit/auth-*.test.ts` (the rules against a real database), `tests/e2e/account.spec.ts` (pages, axe).
