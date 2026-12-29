/** Ask KAIROS and the call bar: nothing is saved without a yes, every yes can be taken back, and danger gets a number to call. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskPage } from "@/inside/help/Ask";
import { AskPanel } from "@/inside/help/AskPanel";
import { CallBar, CallButton } from "@/inside/help/CallBar";
import { neat } from "@/inside/help/Talk";
import { dayNamed, sameDay, withNamedDay } from "@/lib/assistant/day";
import { useAssistantMemory } from "@/lib/assistant/memory";
import { useAssistant } from "@/lib/assistant/store";
import type { AssistantTurnResponse, ConfirmationProposal } from "@/lib/assistant/types";
import { I18nProvider } from "@/lib/i18n";
import { LEDGER_SEED } from "@/lib/demo/money";
import { useDemo } from "@/lib/store";
import type { CallState } from "@/lib/voice/call";

const nav = vi.hoisted(() => ({ path: "/app/ask", query: "", push: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path, useRouter: () => ({ push: nav.push }), useSearchParams: () => new URLSearchParams(nav.query) }));
const api = vi.hoisted(() => ({ turn: vi.fn() }));
vi.mock("@/lib/api/client", async (real) => ({ ...(await real<object>()), postAssistantTurn: api.turn }));
const line = vi.hoisted(() => ({ state: { status: "off", lang: "te", muted: false, heard: "", reply: "", note: "" } as CallState, voice: false, start: vi.fn(), end: vi.fn(), mute: vi.fn(), lang: vi.fn(), clear: vi.fn(), host: vi.fn() }));
vi.mock("@/lib/voice/call", () => ({ callState: () => line.state, serverCallState: () => line.state, subscribeCall: () => () => {}, voiceAvailable: async () => line.voice, startCall: line.start, endCall: line.end, setCallMuted: line.mute, setCallLang: line.lang, clearCallNote: line.clear, bindCallHost: line.host, bindCallMeter: () => {} }));

HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };
Element.prototype.scrollIntoView = () => {};
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));

const show = (el: React.ReactNode) => render(<I18nProvider initial="en">{el}</I18nProvider>);
const answer = (x: Partial<AssistantTurnResponse>) => api.turn.mockResolvedValue({ ok: true, reply: "Here it is.", language: "en", steps: [], uiActions: [], cards: [], confirmation: null, confirmations: [], contextPatch: {}, ...x });
const ask = async (words: string) => { fireEvent.change(document.getElementById("ask-input")!, { target: { value: words } }); fireEvent.click(screen.getByRole("button", { name: "Send" })); await waitFor(() => expect(useAssistant.getState().busy).toBe(false)); };
const diesel: ConfirmationProposal = { id: "c1", operation: "add_ledger_entry", title: "Add ledger entry", summary: "x", details: [], payload: { amountRupees: 1200, category: "fuel", date: "2026-12-25", description: "Diesel for pump", kind: "expense" } };
const weed: ConfirmationProposal = { id: "c2", operation: "add_farm_task", title: "Add farm task", summary: "x", details: [], payload: { fieldId: "fld-east", title: "Weed the East field", due: "2026-12-25" } };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-25T06:00:00Z"));
  Object.assign(nav, { path: "/app/ask", query: "" }); Object.assign(line, { voice: false, state: { status: "off", lang: "te", muted: false, heard: "", reply: "", note: "" } });
  useAssistant.setState({ messages: [], threads: [], recentQueries: [], activeThreadId: null, busy: false, drawerOpen: false }); useAssistantMemory.setState({ facts: [], episodes: [] });
  useDemo.setState({ ledger: LEDGER_SEED, localTasks: [], observations: [] });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });

describe("the day a person names", () => {
  it.each([["weed it on Monday", "2026-12-28"], ["do it tomorrow", "2026-12-26"], ["the day after tomorrow", "2026-12-27"], ["on Friday", "2027-01-01"], ["I paid it yesterday", "2026-12-24"], ["last Monday", "2026-12-21"]])("%s", (text, day) => expect(dayNamed(text, "2026-12-25")).toBe(day));
  it.each(["on 16 December, a Wednesday", "due 2026-12-16", "Monday or Tuesday", "in 3 days", "weed the field"])("leaves %s to the assistant", (text) => expect(dayNamed(text, "2026-12-25")).toBeNull());
  it.each([["on Monday 27 Dec 2026", "on Monday 28 Dec 2026"], ["due 2026-12-27", "due 2026-12-28"], ["on December 27th", "on December 28"], ["on 27 December, 27 bags", "on 28 December, 27 bags"]])("and the sentence follows: %s", (from, to) => {
    const was = { ...weed, payload: { ...weed.payload, due: "2026-12-27" } }; expect(sameDay(from, was, withNamedDay(was, "weed on Monday", "2026-12-25"))).toBe(to);
  });
  it("each thing takes the day of its own part of the sentence", () => {
    const words = "Add 500 rupees labour today and remind me to weed the East field on Monday", was = { ...weed, payload: { ...weed.payload, due: "2026-12-30" } };
    expect(withNamedDay(was, words, "2026-12-25").payload.due).toBe("2026-12-28"); expect(withNamedDay(diesel, words, "2026-12-25").payload.date).toBe("2026-12-25");
    expect(withNamedDay(was, "weed today or on Monday", "2026-12-25").payload.due).toBe("2026-12-30");
  });
  it("moves the job and not the money", () => {
    expect(withNamedDay(weed, "Add diesel, and weed on Monday", "2026-12-25").payload.due).toBe("2026-12-28");
    expect(withNamedDay(diesel, "Add diesel, and weed on Monday", "2026-12-25").payload.date).toBe("2026-12-25");
  });
});

describe("how an answer is written out", () => {
  it.each([
    ["Machilipatnam APMC – ₹3 375.99 / quintal (reported 22 Dec 2026)", "Machilipatnam APMC, ₹3,375.99 / quintal (reported 22 Dec 2026)"],
    ["between ₹2,550 – ₹2,600", "between ₹2,550 to ₹2,600"], ["due 2026-12-28", "due 28 Dec"], ["Please review the task and click Confirm to save it.", "Please review the task and press Yes to save it."], ["4 field(s), NDVI 0.48", "4 fields, greenness 0.48"],
    ["Call 108 / 112 in India. Keep 5 cm of water, 2 to 3 weeks.", "Call 108 / 112 in India. Keep 5 cm of water, 2 to 3 weeks."],
  ])("%s", (from, to) => expect(neat(from)).toBe(to));
});

describe("asking", () => {
  it("starts with what can be said, and sends it as it stands", async () => {
    answer({}); show(<AskPage />);
    fireEvent.click(screen.getByRole("button", { name: "Will it rain this week in Vijayawada?" }));
    await waitFor(() => expect(screen.getByText("Here it is.")).toBeTruthy());
    expect(api.turn.mock.calls[0]![0]).toMatchObject({ message: "Will it rain this week in Vijayawada?" });
  });
  it("saves nothing before the yes, shows every value, saves on yes, and takes it back", async () => {
    answer({ confirmations: [diesel, weed] }); show(<AskPage />);
    await ask("Add 1200 diesel for the pump, and weed the East field on Monday");
    expect(useDemo.getState().ledger).toHaveLength(LEDGER_SEED.length);
    const money = screen.getByRole("region", { name: "Write this in the money book?" }), job = screen.getByRole("region", { name: "Add this job?" });
    expect(money.textContent).toContain("₹1,200"); expect(money.textContent).toContain("Water and diesel"); expect(money.textContent).toContain("Fri, 25 Dec");
    expect(job.textContent).toContain("Mon, 28 Dec"); expect(job.textContent).toContain("East field");
    fireEvent.click(screen.getByRole("button", { name: "Yes to all 2" }));
    expect(useDemo.getState().ledger.at(-1)).toMatchObject({ amount: 120000, category: "irrigation", date: "2026-12-25" });
    expect(useDemo.getState().localTasks).toMatchObject([{ due: "2026-12-28", fieldId: "fld-east" }]);
    expect(screen.getByText("Expense written down: ₹1,200, Diesel for pump, 25 Dec.")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Undo" })[0]!);
    expect(useDemo.getState().ledger).toHaveLength(LEDGER_SEED.length); expect(useDemo.getState().localTasks).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
  it("closes the way back once something else has been written, so that is never lost", async () => {
    answer({ confirmations: [weed] }); show(<AskPage />); await ask("Weed the East field on Monday");
    fireEvent.click(screen.getByRole("button", { name: "Yes, save it" }));
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    const s = useDemo.getState(); s.set("observations", [{ id: "o", fieldId: "fld-east", date: "2026-12-25", type: "Water", value: "4", unit: "cm" }]);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull());
  });
  it("the slip shows the paise that are written, and two taps write once", async () => {
    answer({ confirmations: [{ ...diesel, payload: { ...diesel.payload, amountRupees: 1200.5 } }] }); show(<AskPage />); await ask("Add 1200.50 diesel");
    expect(screen.getByRole("region", { name: "Write this in the money book?" }).textContent).toContain("₹1,200.50");
    const yes = screen.getByRole("button", { name: "Yes, save it" }); fireEvent.click(yes); fireEvent.click(yes);
    expect(useDemo.getState().ledger.slice(LEDGER_SEED.length)).toMatchObject([{ amount: 120050 }]);
  });
  it("an answer without a word is said to be none", async () => { answer({ reply: " " }); show(<AskPage />); await ask("Will it rain?"); expect(screen.getByText(/could not finish/)).toBeTruthy(); expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy(); });
  it("a no saves nothing", async () => {
    answer({ confirmations: [diesel] }); show(<AskPage />); await ask("Add 1200 diesel");
    fireEvent.click(screen.getByRole("button", { name: "No" }));
    expect(useDemo.getState().ledger).toHaveLength(LEDGER_SEED.length); expect(screen.getByText("Not saved")).toBeTruthy();
  });
  it("danger gets numbers to call, in the words that were checked, and is not offered again as a question", async () => {
    answer({ emergency: true, reply: "Urgent safety situation detected (POISONING): Please get human medical or emergency help immediately (call 108 / 112 in India).", steps: ["Safety screen triggered"] });
    show(<AskPage />); await ask("My brother drank pesticide");
    const box = screen.getByRole("alert");
    expect(box.textContent).toContain("Please get human medical or emergency help immediately");
    expect(box.querySelector('a[href="tel:108"]')).toBeTruthy(); expect(box.querySelector('a[href="tel:112"]')).toBeTruthy();
    expect(useAssistant.getState().recentQueries).toEqual([]);
  });
  it("a failure is said plainly, without the service's own words, and can be tried again", async () => {
    answer({ ok: false, reply: "Assistant AI service is not configured on the server (missing GROQ_API_KEY).", errorCode: "GROQ_UNCONFIGURED" }); show(<AskPage />); await ask("Will it rain?");
    expect(document.body.textContent).not.toMatch(/GROQ|API|configured/);
    answer({ reply: "Dry all week." }); vi.setSystemTime(new Date("2026-12-25T06:01:00Z")); fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText("Dry all week.")).toBeTruthy());
  });
  it("an answer, with what its safety checks wrote, is not changed", async () => {
    const reply = "KAIROS gives no pesticide names or amounts. The label on the pack and your extension officer decide."; answer({ reply }); show(<AskPage />); await ask("How much spray?");
    expect(screen.getByText(reply)).toBeTruthy();
  });
  it("remembers and forgets, and old chats open and go", async () => {
    answer({}); show(<AskPage />);
    fireEvent.change(screen.getByRole("textbox", { name: "Something to remember" }), { target: { value: "I sell to Sri Sai Traders" } }); fireEvent.click(screen.getByRole("button", { name: "Remember" }));
    expect(useAssistantMemory.getState().facts).toMatchObject([{ text: "I sell to Sri Sai Traders" }]);
    fireEvent.click(screen.getByRole("button", { name: "Forget: I sell to Sri Sai Traders" })); expect(useAssistantMemory.getState().facts).toEqual([]);
    await ask("Will it rain?"); fireEvent.click(screen.getByRole("button", { name: "New chat" })); expect(useAssistant.getState().messages).toEqual([]);
    const old = screen.getByRole("region", { name: "Old chats" }); fireEvent.click(within(old).getByRole("button", { name: "Will it rain?" })); expect(screen.getByText("Here it is.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New chat" })); fireEvent.click(screen.getByRole("button", { name: "Delete the chat: Will it rain?" })); expect(useAssistant.getState().threads).toEqual([]);
  });
  it("asks about a practice only when told to", async () => {
    nav.query = "topic=kn-awd-irrigation"; answer({}); show(<AskPage />); expect(api.turn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Ask about it" })); await waitFor(() => expect(api.turn).toHaveBeenCalledOnce());
    expect(api.turn.mock.calls[0]![0].message).toContain("Let the paddy field dry a little between irrigations");
  });
  it("on another page the same talk stands in a panel, and not on Ask itself or during a call", async () => {
    useAssistant.setState({ drawerOpen: true, messages: [{ id: "k", who: "kairos", text: "Opened Markets.", createdAt: "", state: "done" }] });
    show(<AskPanel />); expect(screen.queryByRole("complementary")).toBeNull(); cleanup();
    nav.path = "/app/markets"; show(<AskPanel />); expect(await screen.findByText("Opened Markets.")).toBeTruthy(); fireEvent.click(screen.getByRole("button", { name: "Close" })); expect(screen.queryByRole("complementary")).toBeNull(); cleanup();
    useAssistant.setState({ drawerOpen: true }); line.state = { ...line.state, status: "listening" }; show(<AskPanel />); expect(screen.queryByRole("complementary")).toBeNull();
  });
});

describe("calling", () => {
  it("has no button where calls do not work", async () => { show(<CallButton />); await Promise.resolve(); expect(screen.queryByRole("button")).toBeNull(); });
  it("starts, and ends while one is on", async () => {
    line.voice = true; show(<CallButton />); fireEvent.click(await screen.findByRole("button", { name: "Call" })); expect(line.start).toHaveBeenCalledOnce(); cleanup();
    line.state = { ...line.state, status: "listening" }; show(<CallButton />); fireEvent.click(await screen.findByRole("button", { name: "End call" })); expect(line.end).toHaveBeenCalled();
  });
  it("shows what was heard and said, mutes, changes the language and ends", () => {
    line.state = { ...line.state, status: "speaking", heard: "గుంటూరు ధర", reply: "₹2,580" }; show(<CallBar />);
    const bar = screen.getByRole("region", { name: "Voice call with KAIROS" }); expect(within(bar).getByRole("status").textContent).toBe("Speaking"); expect(bar.textContent).toContain("గుంటూరు ధర"); expect(bar.textContent).toContain("₹2,580");
    fireEvent.click(screen.getByRole("button", { name: "Mute" })); expect(line.mute).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole("radio", { name: "English" })); expect(line.lang).toHaveBeenCalledWith("en");
    fireEvent.click(screen.getByRole("button", { name: "End call" })); expect(line.end).toHaveBeenCalled();
  });
  it("says why a call could not start", () => {
    line.state = { ...line.state, note: "micBlocked" }; show(<CallBar />); expect(screen.getByRole("alert").textContent).toContain("may not use the microphone"); fireEvent.click(screen.getByRole("button", { name: "Close" })); expect(line.clear).toHaveBeenCalled();
  });
  it("a spoken request to write something still waits for a yes on the bar", async () => {
    useAssistant.setState({ messages: [{ id: "k", who: "kairos", text: "Check it.", createdAt: "", state: "done", confirmations: [diesel], confirmationStatuses: { c1: "pending" } }] });
    line.state = { ...line.state, status: "listening" }; show(<CallBar />);
    expect(useDemo.getState().ledger).toHaveLength(LEDGER_SEED.length); fireEvent.click(await screen.findByRole("button", { name: "Confirm" })); expect(useDemo.getState().ledger).toHaveLength(LEDGER_SEED.length + 1);
  });
});
