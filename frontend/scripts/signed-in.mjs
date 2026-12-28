/** The farm pages open only after signing in. A browser check that is about those pages, and not about accounts, walks in with this:
 *  `const b = signedIn(await chromium.launch())`. The cookie is empty of rights: no route gives out anything for it. */
export const ME = { session: { id: "check" }, user: { id: "check", name: "Check", email: "check@example.com" } };
export async function letIn(context, base = process.env.PLAYWRIGHT_BASE_URL ?? "") {
  const at = (domain) => ({ name: "kairos.session_token", value: "check", domain, path: "/" }), far = /^https:/.test(base) ? new URL(base).hostname : null;
  await context.addCookies([at("localhost"), at("127.0.0.1"), ...(far ? [{ ...at(far), name: "__Secure-kairos.session_token", secure: true }] : [])]);
  await context.route("**/api/auth/get-session*", (r) => r.fulfill({ json: ME })); return context;
}
export function signedIn(browser) { const make = browser.newContext.bind(browser); browser.newContext = async (o) => letIn(await make(o)); return browser; }
