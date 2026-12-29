/** The farm pages open only after signing in, or with the demo pass. A browser check that is about those pages, and not about accounts, walks in with the pass
 *  and sees the sample farm: `const b = signedIn(await chromium.launch())`. What an account sees is checked in tests/e2e/mine.spec.ts. */
export async function letIn(context, base = process.env.PLAYWRIGHT_BASE_URL ?? "") {
  const hosts = ["localhost", "127.0.0.1", ...(/^https:/.test(base) ? [new URL(base).hostname] : [])];
  await context.addCookies(hosts.map((domain) => ({ name: "kairos.demo", value: "1", domain, path: "/" }))); return context;
}
export function signedIn(browser) { const make = browser.newContext.bind(browser); browser.newContext = async (o) => letIn(await make(o)); return browser; }
