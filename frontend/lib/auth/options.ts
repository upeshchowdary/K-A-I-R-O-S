import type { BetterAuthOptions } from "better-auth";
import { emailOTP } from "better-auth/plugins/email-otp";

/** The one letter the site sends: the code for a forgotten password. */
export interface Letter { to: string; code: string }
export interface AuthParts { url: string; secret: string; database: BetterAuthOptions["database"]; google?: { clientId: string; clientSecret: string }; send: (l: Letter) => Promise<void>; later?: (p: Promise<unknown>) => void }

/** Minutes a code stays good. Village mail can be slow, so ten and not the usual five. */
export const CODE_MINUTES = 10;
export const PASSWORD_MIN = 8;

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
  // An address nobody confirmed may have been typed by a stranger: Google joins such an account only after its email was proved by a new password.
  account: { encryptOAuthTokens: true, accountLinking: { requireLocalEmailVerified: true } },
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  plugins: [emailOTP({
    disableSignUp: true, otpLength: 6, expiresIn: CODE_MINUTES * 60, allowedAttempts: 5, storeOTP: "hashed", rateLimit: { window: 60, max: 6 },
    sendVerificationOTP: async ({ email, otp, type }) => { if (type === "forget-password") await p.send({ to: email, code: otp }); },
  })],
  // ways in that no page offers stay shut
  disabledPaths: ["/sign-in/email-otp", "/email-otp/send-verification-otp", "/email-otp/verify-email", "/send-verification-email", "/forget-password/email-otp", "/request-password-reset", "/reset-password"],
  // Many phones here share one address of their network, so the limits are per minute and not too tight. Kept in the database: a server that sleeps forgets.
  rateLimit: { enabled: true, storage: "database" as const, window: 60, max: 120, customRules: { "/sign-in/email": { window: 60, max: 12 }, "/sign-up/email": { window: 60, max: 6 } } },
  onAPIError: { errorURL: "/sign-in" },
  advanced: { cookiePrefix: "kairos", useSecureCookies: p.url.startsWith("https:"), ...(p.later ? { backgroundTasks: { handler: p.later } } : {}) },
  telemetry: { enabled: false },
}) satisfies BetterAuthOptions;
