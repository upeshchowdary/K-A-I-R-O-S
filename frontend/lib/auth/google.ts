import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { symmetricDecodeJWT, symmetricEncodeJWT } from "better-auth/crypto";
import * as z from "zod";

/**
 * Continue with Google (owner, 2026-12-29). An email that has an account: in at once, whichever way that account was made. A new email: nothing is made
 * yet; Google's word on who this is waits in a sealed cookie while the visitor chooses a username and a password, and only then is there an account.
 */
export const JOIN_MINUTES = 15;
/** The error Google's way back ends with when the email is new. The sign-in page turns it into the last step. */
export const NEW_HERE = "new_here";
const COOKIE = "google_join", SALT = "kairos-google-join";
interface Waiting { email: string; name: string; sub: string }
type Validate = NonNullable<NonNullable<BetterAuthOptions["user"]>["validateUserInfo"]>;
type Ctx = Parameters<Validate>[1];

const cookie = (ctx: Ctx) => ctx.context.createAuthCookie(COOKIE, { maxAge: JOIN_MINUTES * 60 });
async function waiting(ctx: Ctx): Promise<Waiting | null> {
  const sealed = ctx.getCookie(cookie(ctx).name); if (!sealed) return null;
  const w = await symmetricDecodeJWT<Waiting>(sealed, ctx.context.secretConfig, SALT).catch(() => null); return w?.email && w.sub ? { email: w.email, name: w.name ?? "", sub: w.sub } : null;
}

/** Asked by the library before Google makes, joins or opens an account. Whatever goes wrong in here refuses. */
export const atGoogle: Validate = async ({ user, source }, ctx) => {
  if (source.method !== "oauth" || source.action === "sign-in") return;
  const email = String(user.email ?? "").toLowerCase(), sub = source.oauth?.profile?.sub; if (user.emailVerified !== true || !email || typeof sub !== "string") return { error: "email_not_verified" };
  if (source.action === "create-user") {
    const c = cookie(ctx); ctx.setCookie(c.name, await symmetricEncodeJWT({ email, name: String(user.name ?? "").trim().slice(0, 40), sub }, ctx.context.secretConfig, SALT, JOIN_MINUTES * 60), c.attributes); return { error: NEW_HERE };
  }
  // Signing up asks for no proof of the email, so a stranger may have opened this account and be waiting in it. Google proves whose it is now:
  // a password and sessions from before any proof end here. An account whose email was proved keeps both.
  const db = ctx.context.internalAdapter, had = user.id ? await db.findUserById(user.id) : null; if (!had) return { error: "unable_to_link_account" };
  if (!had.emailVerified) { for (const a of await db.findAccounts(had.id)) if (a.providerId === "credential") await db.deleteAccount(a.id); await db.deleteUserSessions(had.id); }
};

/** The last step for a new email: who is waiting, and the account itself. */
export const googleJoin = (tooCommon: (password: string, email: string) => boolean) => ({
  id: "kairos-google-join",
  endpoints: {
    googleWaiting: createAuthEndpoint("/google/waiting", { method: "GET" }, async (ctx) => { const w = await waiting(ctx); return ctx.json(w && { email: w.email, name: w.name }); }),
    googleFinish: createAuthEndpoint("/google/finish", { method: "POST", body: z.object({ name: z.string(), password: z.string() }) }, async (ctx) => {
      const no = (code: string, status: "BAD_REQUEST" | "UNPROCESSABLE_ENTITY" = "BAD_REQUEST") => new APIError(status, { code, message: code });
      const w = await waiting(ctx), { password } = ctx.body, name = ctx.body.name.trim(), c = cookie(ctx), db = ctx.context.internalAdapter, { minPasswordLength, maxPasswordLength } = ctx.context.password.config;
      if (!w) throw no("GOOGLE_TOO_LATE"); if (!name) throw no("NAME_REQUIRED"); if (password.length < minPasswordLength) throw no("PASSWORD_TOO_SHORT"); if (password.length > maxPasswordLength) throw no("PASSWORD_TOO_LONG"); if (tooCommon(password, w.email)) throw no("PASSWORD_TOO_COMMON");
      if (await db.findUserByEmail(w.email)) throw no("USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", "UNPROCESSABLE_ENTITY");
      const hash = await ctx.context.password.hash(password), user = await db.createUser({ email: w.email, name, emailVerified: true }, { method: "google-join" });
      try { await db.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: hash }); await db.linkAccount({ userId: user.id, providerId: "google", accountId: w.sub }); }
      catch (e) { await db.deleteUser(user.id); throw e; } // no half account
      const session = await db.createSession(user.id); await setSessionCookie(ctx, { session, user }); ctx.setCookie(c.name, "", { ...c.attributes, maxAge: 0 }); return ctx.json({ ok: true });
    }),
  },
}) satisfies BetterAuthPlugin;
