// The knowledge pages render on the server for every card, and say on each page that nobody has checked them.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { PRACTICES, sourcesOf } from "@/lib/knowledge/library";

let id = "";
vi.mock("next/navigation", () => ({
  usePathname: () => (id ? `/app/knowledge/${id}` : "/app/knowledge"), useParams: () => ({ id }), useRouter: () => ({ push: () => {} }), useSearchParams: () => new URLSearchParams(),
  notFound: () => { throw new Error("not found"); },
}));

import KnowledgePage from "@/app/(current)/app/knowledge/page";
import PracticePage from "@/app/(current)/app/knowledge/[id]/page";

const render = (el: React.ReactNode) => renderToStaticMarkup(<I18nProvider initial="en">{el}</I18nProvider>);

describe("knowledge pages", () => {
  it("the list shows every card, the farm's season, the claims apart, and its status", () => {
    id = "";
    const html = render(<KnowledgePage />);
    for (const p of PRACTICES) expect(html, p.id).toContain(`/app/knowledge/${p.id}`);
    expect(html).toContain("Useful now");
    expect(html).toContain("Canal-side field: paddy, day 52 after transplanting.");
    expect(html).toContain("Popular claims the proof does not support");
    expect(html).toContain("Not yet checked by an agronomist");
    expect(html).not.toMatch(/undefined|\{\w+\}|NaN/);
  });
  it.each(PRACTICES.map((p) => p.id))("%s renders with its steps, limits and numbered sources", (x) => {
    id = x;
    const p = PRACTICES.find((q) => q.id === x)!;
    const html = render(<PracticePage />);
    expect(html).toContain(p.verdict === "weak" ? "What to avoid" : "When not to do it");
    expect(html).toContain("Not yet checked by an agronomist");
    expect(html).toContain(`id="src-${sourcesOf(p).length}"`);
    expect(html.includes("KAIROS gives no pesticide names or amounts.")).toBe(!!p.pesticide);
    // every citation points at a source that is on the page
    for (const [, n] of html.matchAll(/href="#src-(\d+)"/g)) expect(html).toContain(`id="src-${n}"`);
    expect(html).not.toMatch(/undefined|\{\w+\}|NaN/);
  });
  it("an old saved address opens the card that replaced it; an unknown one is not found", () => {
    id = "kn-zinc-nursery";
    expect(render(<PracticePage />)).toContain("Give zinc where the soil is short of it");
    id = "kn-nothing";
    expect(() => render(<PracticePage />)).toThrow("not found");
  });
});
