/** More: notices made from what is really so, settings that do something, and data that is counted, handed over and deleted. */
import { existsSync, readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Help from "@/app/(grain)/app/more/help/page";
import Home from "@/app/(grain)/app/more/home/page";
import MyData from "@/app/(grain)/app/more/data/page";
import News from "@/app/(grain)/app/more/notifications/page";
import Settings from "@/app/(grain)/app/more/settings/page";
import { NowProvider } from "@/grain/app/now";
import { clearAll } from "@/inside/help/Clear";
import { Comfort, isStill } from "@/inside/help/Comfort";
import { PAGES as PLACES } from "@/inside/help/places";
import { useSupply } from "@/inside/supply/store";
import { useTrade } from "@/inside/trade/store";
import { useAssistantMemory } from "@/lib/assistant/memory";
import { useAssistant } from "@/lib/assistant/store";
import { LEDGER_SEED } from "@/lib/demo/money";
import { practiceById } from "@/lib/knowledge/library";
import { I18nProvider } from "@/lib/i18n";
import { rupees } from "@/lib/format";
import { useDemo } from "@/lib/store";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/more/home", useRouter: () => ({ push() {} }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/data/live", async (real) => ({ ...(await real<object>()), useLiveWeather: () => ({ data: null, status: "error", reload() {} }), useMarketReport: () => ({ data: null, status: "error", reload() {} }) }));
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };
class Seen { observe() {} disconnect() {} unobserve() {} }
vi.stubGlobal("IntersectionObserver", Seen);
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));

const NOW = Date.parse("2026-12-25T06:00:00Z");
const PAGES = { home: Home, notifications: News, settings: Settings, data: MyData, help: Help };
const open = async (section: keyof typeof PAGES) => { const Page = PAGES[section]; render(<NowProvider initial={NOW} still><I18nProvider initial="en"><Page /></I18nProvider></NowProvider>); await screen.findByRole("heading", { level: 1 }); };
const mine = { ...LEDGER_SEED[0]!, id: "led-own-x1", date: "2026-12-25", amount: rupees(500), description: { en: "Rope" } };

beforeEach(async () => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); localStorage.clear(); await clearAll(); useDemo.setState({ fontSize: "normal", motion: null, farmId: "farm-kothapalli", seasonId: "ssn-rabi-2026" }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("notices", () => {
  it("lists what is really waiting, and says when the live parts did not load", async () => {
    await open("notifications");
    const text = document.body.textContent!;
    expect(text).toContain("Lower the water in the canal-side field"); expect(text).toMatch(/entries have no bill/); expect(text).toMatch(/Waits for your yes/); expect(text).toMatch(/Insecticide A: 700\sg short/);
    expect(text).toContain("The weather did not load"); expect(text).toContain("The mandi report did not load");
    expect(text).not.toMatch(/undefined|NaN|\{\w+\}|demo/i);
  });
  it("a finished job leaves the list", async () => {
    useDemo.getState().setTask("tsk-drain", "done"); await open("notifications"); expect(document.body.textContent).not.toContain("Lower the water in the canal-side field");
  });
  it("one can be read, then all, and the list of unread ones is then empty", async () => {
    await open("notifications");
    const some = screen.getAllByRole("button", { name: /^Mark as read:/ }), n = some.length; fireEvent.click(some[0]!);
    expect(screen.getAllByRole("button", { name: /^Mark as read:/ })).toHaveLength(n - 1); expect(useDemo.getState().readNotifications).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Mark all as read" })); fireEvent.click(screen.getByRole("button", { name: "Not read" })); expect(screen.getByText("You have read everything")).toBeTruthy();
  });
});

describe("settings", () => {
  it("text size and movement are kept and reach the page itself", async () => {
    await open("settings"); render(<Comfort />); // the frame carries it on every page
    fireEvent.click(screen.getByRole("radio", { name: /^Large/ })); expect(document.documentElement.dataset.font).toBe("large");
    fireEvent.click(screen.getByRole("radio", { name: /^Less movement/ })); expect(useDemo.getState().motion).toBe("reduced"); expect(document.documentElement.dataset.motion).toBe("reduced"); expect(isStill()).toBe(true); cleanup();
    document.documentElement.dataset.font = ""; render(<Comfort />); expect(document.documentElement.dataset.font).toBe("large");
  });
  it("the frame of every page carries it, not the Settings page alone", () => { expect(readFileSync("inside/Shell.tsx", "utf8")).toContain("<Comfort />"); });
  it("the weight chosen here is the one the money pages use", async () => { await open("settings"); fireEvent.click(screen.getByRole("radio", { name: "Quintals, 100 kg" })); expect(useTrade.getState().unit).toBe("q"); });
  it("another farm brings its own season", async () => { await open("settings"); fireEvent.change(screen.getByRole("combobox", { name: "Which farm" }), { target: { value: "farm-empty" } }); expect(useDemo.getState()).toMatchObject({ farmId: "farm-empty", seasonId: "ssn-own-rabi-2026" }); });
});

describe("my data", () => {
  const fillUp = () => {
    useDemo.setState({ ledger: [...LEDGER_SEED, mine], bookmarks: ["kn-straw"], schemeFacts: { _known: { land_tenure: "TENANT" } } }); useTrade.setState({ bags: 40, paid: { a: 1 } }); useSupply.setState({ counts: { "prd-urea": { haveG: 1, needG: 2, day: "2026-12-25" } } });
    useAssistantMemory.getState().upsertFact({ key: "buyer", text: "Sri Sai Traders" }); useAssistant.setState({ messages: [{ id: "a", who: "you", text: "hello", createdAt: "" }] });
    for (const k of ["kairos.my-land", "kairos-moved", "kairos-mandi-last", "kairos-grow-facts", "kairos-something-new"]) localStorage.setItem(k, "{}"); localStorage.setItem("another-site", "stays");
  };
  it("counts what a person wrote, not the sample farm", async () => { await open("data"); expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Nothing of yours is kept yet"); cleanup(); fillUp(); await open("data"); expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("6 things of yours are kept on this phone"); });
  it("nothing goes without a yes; with it everything goes, also the notes of pages added later, and the way the phone is set stays", async () => {
    fillUp(); useDemo.setState({ fontSize: "large" }); useTrade.setState({ unit: "q" }); await open("data");
    fireEvent.click(screen.getByRole("button", { name: "Delete everything" })); const sheet = document.querySelector("dialog")!; expect(sheet.textContent).toContain("Entries in the money book"); expect(useDemo.getState().bookmarks).toHaveLength(1);
    fireEvent.click(within(sheet).getByRole("button", { name: "Yes, delete it all" }));
    await waitFor(() => expect(localStorage.getItem("kairos.my-land")).toBeNull());
    for (const k of ["kairos-moved", "kairos-mandi-last", "kairos-grow-facts", "kairos-something-new"]) expect(localStorage.getItem(k), k).toBeNull();
    expect(localStorage.getItem("another-site")).toBe("stays"); expect(useDemo.getState().ledger).toHaveLength(LEDGER_SEED.length); expect(useDemo.getState().schemeFacts).toEqual({}); expect(useTrade.getState()).toMatchObject({ bags: null, paid: {}, unit: "q" }); expect(useSupply.getState().counts).toEqual({}); expect(useAssistantMemory.getState().facts).toEqual([]); expect(useAssistant.getState().messages).toEqual([]); expect(useDemo.getState().fontSize).toBe("large");
  });
  it("the copy holds every store and only counts the photos", async () => {
    fillUp(); let blob: Blob | undefined; URL.createObjectURL = (b) => { blob = b as Blob; return "blob:x"; }; URL.revokeObjectURL = () => {}; HTMLAnchorElement.prototype.click = () => {};
    await open("data"); fireEvent.click(screen.getByRole("button", { name: "Download my data" })); await waitFor(() => expect(blob).toBeTruthy());
    const file = JSON.parse(await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.readAsText(blob!); }));
    expect(file.yourEntries).toMatchObject([{ id: "led-own-x1" }]); expect(file.money.bags).toBe(40); expect(file.stock.counts["prd-urea"]).toBeTruthy(); expect(file.assistant.remembers).toMatchObject([{ text: "Sri Sai Traders" }]); expect(file.photos).toEqual({ count: 0, included: false }); expect(file.other).toHaveProperty("kairos-something-new");
  });
});

describe("help and the index", () => {
  it("gives the numbers first and the card's own words, unchanged", async () => {
    await open("help"); expect(document.querySelector('a[href="tel:108"]')).toBeTruthy(); expect(document.querySelector('a[href="tel:112"]')).toBeTruthy();
    const step = practiceById("kn-pesticide-safety")!.steps.find((x) => /108/.test(x.t))!; const box = screen.getByRole("region", { name: "Someone feels ill after spraying" });
    expect([...box.querySelectorAll("ol li")].map((x) => x.textContent).join(" ")).toBe(step.t); expect(box.textContent).toContain(step.when); expect(box.textContent).toContain("No doctor has checked them");
  });
  it("finds a page by an everyday word", async () => {
    await open("home"); const all = screen.getAllByRole("link").length; fireEvent.change(screen.getByRole("searchbox"), { target: { value: "loan" } }); expect(screen.getAllByRole("link").length).toBeLessThan(all); expect(screen.getByRole("link", { name: /^Schemes/ })).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } }); expect(screen.getByText("No page is called that")).toBeTruthy();
  });
  it("every page it lists is there", () => { for (const [id, href] of PLACES.flatMap((g) => g.items)) expect(existsSync(`app/(grain)${href}/page.tsx`), id).toBe(true); });
});
