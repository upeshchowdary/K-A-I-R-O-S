import type { BetterAuthOptions } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { emailOTP } from "better-auth/plugins/email-otp";
import { atGoogle, googleJoin } from "./google.ts";
import { kept } from "./kept.ts";

/** The one letter the site sends: the code for a forgotten password. */
export interface Letter { to: string; code: string }
export interface AuthParts { url: string; secret: string; database: BetterAuthOptions["database"]; google?: { clientId: string; clientSecret: string }; send: (l: Letter) => Promise<void>; later?: (p: Promise<unknown>) => void }

/** Minutes a code stays good. Village mail can be slow, so ten and not the usual five. */
export const CODE_MINUTES = 10;
export const PASSWORD_MIN = 8;
/** Codes one address may ask for in a day. Each code allows five guesses, so without this somebody patient could try thousands. */
export const CODES_A_DAY = 10;
/** The first passwords anybody would try. Short on purpose: how good any other password is, the page says and the farmer decides. */
const FIRST_TRIED = /^(?:(.)\1+|0?12345678\d*0?|87654321|98765432\d*0?|pass(?:word|w0rd)\d{0,4}|qwerty(?:ui(?:op)?|\d{2,6})|abcd(?:efgh|1234)|iloveyou\d?|(?:welcome|admin|india|krishna|kairos|farmer)@?\d{1,4})$/i;
export const tooCommon = (password: string, email = "") => FIRST_TRIED.test(password) || (email !== "" && [email, email.split("@")[0]].includes(password.toLowerCase()));

/** Minutes after signing in with Google in which an account without a password may be deleted. */
export const FRESH_MINUTES = 10;
const text = (x: unknown) => (typeof x === "string" ? x : "");
/** Runs before any call is answered: refuses the commonest passwords, asks for the password before an account is deleted, and counts the codes an address asks for. The count is the same for addresses without an account, so it tells nothing. */
const before = createAuthMiddleware(async (ctx) => {
  const body = (ctx.body ?? {}) as Record<string, unknown>, email = text(body.email).trim().toLowerCase();
  if ((ctx.path === "/sign-up/email" || ctx.path === "/email-otp/reset-password") && tooCommon(text(body.password), email)) throw new APIError("BAD_REQUEST", { code: "PASSWORD_TOO_COMMON", message: "Password too common" });
  // a phone left open must not be enough to delete somebody's farm. Without a password, the library itself asks for a sign-in of the last minutes (freshAge).
  if (ctx.path === "/delete-user" && !text(body.password)) { const s = await getSessionFromCtx(ctx); if (s && (await ctx.context.internalAdapter.findAccounts(s.user.id)).some((a) => a.providerId === "credential")) throw new APIError("BAD_REQUEST", { code: "PASSWORD_REQUIRED", message: "Password required" }); }
  if (ctx.path !== "/email-otp/request-password-reset" || !email || email.length > 254) return;
  const db = ctx.context.internalAdapter, identifier = `codes-asked-${email}`, had = await db.findVerificationValue(identifier), now = new Date();
  if (!had || had.expiresAt < now) { if (had) await db.deleteVerificationByIdentifier(identifier); await db.createVerificationValue({ identifier, value: "1", expiresAt: new Date(now.getTime() + 86_400_000) }); return; }
  if (Number(had.value) >= CODES_A_DAY) throw new APIError("TOO_MANY_REQUESTS", { code: "TOO_MANY_CODES", message: "Too many codes today" });
  await db.updateVerificationByIdentifier(identifier, { value: String(Number(had.value) + 1) });
});

/**
 * Every rule of the accounts in one place. Nothing here imports from the site, so scripts/auth/setup.mjs can read it as well.
 * Passwords are hashed (scrypt) and sessions kept by Better Auth; a code is stored only as a hash, works once and dies after five wrong tries.
 */
export const authOptions = (p: AuthParts) => ({
  appName: "KAIROS", baseURL: p.url, basePath: "/api/auth", secret: p.secret, database: p.database,
  emailAndPassword: {
    // a username, an email and a password are enough (owner, 2026-12-28): no code by email to open an account, and you are in at once
    enabled: true, requireEmailVerification: false, autoSignIn: true, minPasswordLength: PASSWORD_MIN, maxPasswordLength: 128,
    // whoever knew the old password is signed out everywhere
    revokeSessionsOnPasswordReset: true,
  },
  ...(p.google ? { socialProviders: { google: { ...p.google, prompt: "select_account" as const } } } : {}),
  // Google opens an account made with a password at once (owner, 2026-12-29). An address nobody confirmed may have been typed by a stranger: atGoogle shuts them out.
  account: { encryptOAuthTokens: true, accountLinking: { requireLocalEmailVerified: false } },
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24, freshAge: FRESH_MINUTES * 60 },
  plugins: [kept(), googleJoin(tooCommon), emailOTP({
    disableSignUp: true, otpLength: 6, expiresIn: CODE_MINUTES * 60, allowedAttempts: 5, storeOTP: "hashed", rateLimit: { window: 60, max: 6 },
    sendVerificationOTP: async ({ email, otp, type }) => { if (type === "forget-password") await p.send({ to: email, code: otp }); },
  })],
  hooks: { before },
  // only what the site shows is kept: a name of a sensible length, and not the address of the Google photo
  databaseHooks: { user: { create: { before: async (user) => ({ data: { ...user, name: user.name.trim().slice(0, 80), image: null } }) },
    // the tables take what was saved, the sessions and the password along; the notes about codes carry the email and go here
    delete: { after: async (user, ctx) => { for (const k of ["codes-asked-", "forget-password-otp-"]) await ctx?.context.internalAdapter.deleteVerificationByIdentifier(k + user.email); } } } },
  user: { deleteUser: { enabled: true }, validateUserInfo: atGoogle },
  // whatever no page uses stays shut
  disabledPaths: ["/sign-in/email-otp", "/email-otp/send-verification-otp", "/email-otp/verify-email", "/email-otp/request-email-change", "/email-otp/change-email", "/send-verification-email", "/verify-email", "/forget-password/email-otp", "/request-password-reset", "/reset-password",
    "/update-user", "/update-session", "/change-email", "/change-password", "/verify-password", "/delete-user/callback", "/link-social", "/unlink-account", "/account-info", "/get-access-token", "/refresh-token", "/list-sessions"],
  // Many phones here share one address of their network, so the limits are not too tight. The count starts again only after a whole minute without a try, so on a busy
  // address it adds up: "who am I", asked with every page, is not counted at all (its key cannot be guessed). Kept in the database: a server that sleeps forgets.
  rateLimit: { enabled: true, storage: "database" as const, window: 60, max: 120, customRules: { "/get-session": false as const, "/sign-in/email": { window: 60, max: 20 }, "/sign-up/email": { window: 60, max: 20 }, "/sign-in/social": { window: 60, max: 20 }, "/google/finish": { window: 60, max: 6 }, "/delete-user": { window: 60, max: 6 } } },
  onAPIError: { errorURL: "/sign-in" },
  advanced: { cookiePrefix: "kairos", useSecureCookies: p.url.startsWith("https:"), ...(p.later ? { backgroundTasks: { handler: p.later } } : {}) },
  telemetry: { enabled: false },
}) satisfies BetterAuthOptions;
