// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { write } from "@/lib/auth/mail";
import { authOptions, CODES_A_DAY, tooCommon, type Letter } from "@/lib/auth/options";
import { siteUrl } from "@/lib/auth/server";

const URL_ = "http://localhost:3500", MAIL = "ravi@example.com", PASS = "blue canal gate"; let sent: Letter[], db: DatabaseSync, call: (path: string, body?: object, cookie?: string) => Promise<Response>;
const code = () => sent.at(-1)?.code ?? "";
beforeEach(async () => {
  sent = []; db = new DatabaseSync(":memory:"); const o = { ...authOptions({ url: URL_, secret: "s".repeat(40), database: db as BetterAuthOptions["database"], send: async (l) => { sent.push(l); } }), rateLimit: { enabled: false } }; await (await getMigrations(o)).runMigrations(); const a = betterAuth(o);
  call = (path, body, cookie) => a.handler(new Request(`${URL_}/api/auth${path}`, { method: body ? "POST" : "GET", headers: { origin: URL_, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body && JSON.stringify(body) }));
});
const cookie = (r: Response) => r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "), who = async (c: string) => (await (await call("/get-session", undefined, c)).json()) as { user: { email: string } } | null;
const join = () => call("/sign-up/email", { name: "ravi", email: MAIL, password: PASS });
const signIn = (password: string) => call("/sign-in/email", { email: MAIL, password });

describe("accounts: the rules", () => {
  it("a username, an email and a password are enough: you are in at once and no letter goes out", async () => { const r = await join(); expect(r.status).toBe(200); expect((await who(cookie(r)))?.user.email).toBe(MAIL); expect(sent).toEqual([]); expect((await signIn(PASS)).status).toBe(200); expect((await signIn("something else")).status).toBe(401); });
  it("one email has one account, and a second try does not touch the first", async () => { await join(); const r = await call("/sign-up/email", { name: "x", email: MAIL.toUpperCase(), password: "whatever else" }); expect(r.status).toBe(422); expect(((await r.json()) as { code: string }).code).toBe("USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"); expect((await signIn(PASS)).status).toBe(200); expect((await signIn("whatever else")).status).toBe(401); });
  it("keeps neither the password nor the code readable", async () => { await join(); await call("/email-otp/request-password-reset", { email: MAIL }); const all = JSON.stringify([db.prepare("select * from account").all(), db.prepare("select * from verification").all()]); expect(code()).toMatch(/^\d{6}$/); expect(all).not.toContain(PASS); expect(all).not.toContain(code()); });
  it("ends a code after five wrong tries", async () => { await join(); await call("/email-otp/request-password-reset", { email: MAIL }); const right = code(), bad = right === "000000" ? "111111" : "000000", with_ = (otp: string) => call("/email-otp/reset-password", { email: MAIL, otp, password: "seven buffaloes" }); for (let k = 0; k < 6; k++) expect((await with_(bad)).ok).toBe(false); expect((await with_(right)).ok).toBe(false); expect((await signIn(PASS)).status).toBe(200); });
  it("a new password signs every other device out, and the code works once", async () => {
    const old = cookie(await join()); expect(await who(old)).not.toBeNull(); await call("/email-otp/request-password-reset", { email: MAIL }); const c = code(); expect((await call("/email-otp/reset-password", { email: MAIL, otp: c, password: "seven buffaloes" })).status).toBe(200);
    expect(await who(old)).toBeNull(); expect((await signIn(PASS)).status).toBe(401); expect((await signIn("seven buffaloes")).status).toBe(200); expect((await call("/email-otp/reset-password", { email: MAIL, otp: c, password: "somebody else" })).ok).toBe(false);
  });
  it("a request for a new password does not tell a stranger which addresses have an account", async () => { await join(); const known = await (await call("/email-otp/request-password-reset", { email: MAIL })).text(), n = sent.length, unknown = await (await call("/email-otp/request-password-reset", { email: "nobody@example.com" })).text(); expect(unknown).toBe(known); expect(sent.length).toBe(n); });
  it("keeps the doors shut that no page uses", async () => { await join(); for (const p of ["/sign-in/email-otp", "/request-password-reset", "/email-otp/send-verification-otp", "/email-otp/verify-email"]) expect((await call(p, { email: MAIL, otp: "123456", type: "sign-in" })).status, p).toBe(404); });
  it("sends one address only so many codes a day, and says the same for an address without an account", async () => {
    await join(); const ask = (email: string) => call("/email-otp/request-password-reset", { email });
    for (const email of [MAIL, "nobody@example.com"]) { for (let k = 0; k < CODES_A_DAY; k++) expect((await ask(k % 2 ? email.toUpperCase() : email)).status).toBe(200); const r = await ask(email); expect(r.status).toBe(429); expect(((await r.json()) as { code: string }).code).toBe("TOO_MANY_CODES"); }
    expect(sent.length).toBe(CODES_A_DAY); db.prepare("update verification set expiresAt = ? where identifier like 'codes-asked-%'").run(new Date(Date.now() - 1000).toISOString()); expect((await ask(MAIL)).status).toBe(200);
  });
  it("refuses the passwords everybody tries first, for a new account and for a new password", async () => {
    for (const password of ["password", "12345678", "11111111", "qwerty123", "India@123", "ravi@example.com"]) { const r = await call("/sign-up/email", { name: "r", email: MAIL, password }); expect(r.status, password).toBe(400); expect(((await r.json()) as { code: string }).code).toBe("PASSWORD_TOO_COMMON"); }
    await join(); await call("/email-otp/request-password-reset", { email: MAIL }); expect((await call("/email-otp/reset-password", { email: MAIL, otp: code(), password: "password1" })).status).toBe(400); expect((await signIn(PASS)).status).toBe(200);
    for (const good of [PASS, "seven buffaloes", "9848022338", "passion fruit", "Indian Ocean"]) expect(tooCommon(good, MAIL), good).toBe(false);
  });
  it("keeps a name of a sensible length and no photo address", async () => { await call("/sign-up/email", { name: "r".repeat(5000), email: MAIL, password: PASS, image: "https://x.example/p.jpg" }); expect(db.prepare("select length(name) n, image from user").get()).toMatchObject({ n: 80, image: null }); });
  it("gives a signed-in browser no more doors than the site uses", async () => { const c = cookie(await join()); for (const p of ["/update-user", "/change-email", "/change-password", "/delete-user", "/link-social", "/unlink-account", "/get-access-token", "/verify-password"]) expect((await call(p, { name: "x", password: PASS, newPassword: "seven buffaloes", currentPassword: PASS, provider: "google", providerId: "credential" }, c)).status, p).toBe(404); for (const p of ["/list-sessions", "/list-accounts"]) expect((await call(p, undefined, c)).status, p).toBe(404); });
  it("asks for at least eight characters", async () => { expect((await call("/sign-up/email", { name: "r", email: MAIL, password: "short" })).status).toBe(400); });
});

describe("accounts: where they may run", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("believes a local address only on the owner's computer", () => { vi.stubEnv("AUTH_URL", ""); vi.stubEnv("VERCEL", ""); vi.stubEnv("RENDER", ""); expect(siteUrl("localhost:3500")).toEqual({ url: "http://localhost:3500", local: true }); expect(siteUrl("localhost.evil.example")).toBeNull(); expect(siteUrl("192.168.1.5:3500")).toBeNull(); vi.stubEnv("VERCEL", "1"); expect(siteUrl("localhost:3500")).toBeNull(); });
  it("online it uses the address it was given, never the one it was called by", () => { vi.stubEnv("VERCEL", "1"); vi.stubEnv("AUTH_URL", "https://kairos.example/x"); expect(siteUrl("evil.example")).toEqual({ url: "https://kairos.example", local: false }); vi.stubEnv("AUTH_URL", "http://kairos.example"); expect(siteUrl("kairos.example")).toBeNull(); });
  it("writes a letter with the code and no word a visitor typed", () => { const l = write({ to: "a@b.in", code: "402913" }, "https://kairos.example"); expect(l.subject).toContain("402913"); expect(l.text).toContain("10 minutes"); expect(l.html).toContain("402913"); expect(l.html).not.toContain("a@b.in"); });
});
