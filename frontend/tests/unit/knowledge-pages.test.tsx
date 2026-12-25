// The knowledge pages render on the server for every card, and say on each page that nobody has checked them.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import KnowledgePage from "@/app/(grain)/app/knowledge/page";
import PracticePage, { generateMetadata } from "@/app/(grain)/app/knowledge/[id]/page";
import { NowProvider } from "@/grain/app/now";
import { I18nProvider } from "@/lib/i18n";
import { rung } from "@/lib/knowledge/ladder";
import { PRACTICES, sourcesOf } from "@/lib/knowledge/library";

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));

const UNCHECKED = "Not yet checked by an agronomist";
const render = (el: React.ReactNode) => renderToStaticMarkup(<NowProvider initial={Date.parse("2026-12-24T06:00:00Z")} still><I18nProvider initial="en">{el}</I18nProvider></NowProvider>);
const open = async (id: string) => render(await PracticePage({ params: Promise.resolve({ id }) }));

describe("knowledge pages", () => {
  it("the list shows every card, the farm's season, the claims apart, and its status", () => {
    const html = render(<KnowledgePage />);
    for (const p of PRACTICES) expect(html, p.id).toContain(`/app/knowledge/${p.id}`);
    expect(html).toContain("Useful now");
    // the sample farm's dates move with the calendar, so its paddy is as old here as on every other page
    expect(html).toContain("Canal-side field: paddy, day 34 after transplanting. Sample farm.");
    expect(html).toContain("Popular claims the proof does not support");
    expect(html).not.toMatch(/undefined|\{\w+\}|NaN/);
  });
  it("every card on the list says how strong its proof is, and that nobody has checked it", () => {
    const html = render(<KnowledgePage />);
    const rows = html.split("<li>").map((x) => x.split("</a>")[0]!).filter((x) => /^<a href="\/app\/knowledge\//.test(x) && x.includes("<small>"));
    expect(rows).toHaveLength(PRACTICES.length);
    for (const r of rows) { expect(r).toMatch(/step [1-5] of 5/); expect(r).toContain(UNCHECKED); }
  });
  it.each(PRACTICES.map((p) => p.id))("%s renders with its proof, steps, limits and numbered sources", async (id) => {
    const p = PRACTICES.find((q) => q.id === id)!;
    const html = await open(id);
    expect(html).toContain(p.verdict === "weak" ? "What to avoid" : "When not to do it");
    expect(html).toContain(UNCHECKED);
    expect(html).toContain(`step ${rung(p.strength)} of 5`);
    expect(html).toContain(`id="src-${sourcesOf(p).length}"`);
    expect(html.includes("KAIROS gives no pesticide names or amounts.")).toBe(!!p.pesticide);
    // every citation points at a source that is on the page
    for (const [, n] of html.matchAll(/href="#src-(\d+)"/g)) expect(html).toContain(`id="src-${n}"`);
    expect(html).not.toMatch(/undefined|\{\w+\}|NaN/);
  });
  it("an old saved address opens the card that replaced it; an unknown one is not found", async () => {
    expect(await open("kn-zinc-nursery")).toContain("Give zinc where the soil is short of it");
    expect((await generateMetadata({ params: Promise.resolve({ id: "kn-zinc-nursery" }) })).title).toContain("Give zinc");
    await expect(open("kn-nothing")).rejects.toThrow("not found");
  });
});
