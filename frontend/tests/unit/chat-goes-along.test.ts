/** The faults of 25 December 2026: a chat that vanished with the page, map requests nobody read, and calls that hung up on "Mumbai". */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { executeUiActions, runAssistantTurn, cancelActiveAssistantTurn } from "@/lib/assistant/executor";
import { ACTION_REGISTRY } from "@/lib/assistant/registry";
import { useAssistant } from "@/lib/assistant/store";
import { fieldMeant, orderOf, orderOfPage } from "@/lib/maps/orders";
import { callControl } from "@/lib/voice/call";

const api = vi.hoisted(() => ({ turn: vi.fn() }));
vi.mock("@/lib/api/client", async (real) => ({ ...(await real<object>()), postAssistantTurn: api.turn }));
const router = { push: vi.fn() } as unknown as Parameters<typeof executeUiActions>[1];
beforeEach(() => { vi.clearAllMocks(); useAssistant.setState({ messages: [], busy: false, drawerOpen: false, pageControl: {} }); });

describe("a call ends only when it is told to", () => {
  it.each(["ముంబై ఉల్లి ధర ఎంత", "బైట వర్షం పడుతుందా", "మొబైల్ సెట్టింగ్స్ తెరువు", "నేను ఇక్కడే ఉంటాను", "బై ది వే ధర ఎంత", "that's all my cotton sales", "stop the call to labour", "repeat purchase of urea", "go to market"])("%s is a request", (x) => expect(callControl(x)).toBeUndefined());
  it.each(["bye", "Okay, bye.", "bye bye", "Good bye KAIROS", "that's all, thank you", "please end the call now", "hang up", "బై", "సరే బై", "బై బై", "ఉంటానండి", "సరేనండి, ఇంక చాలు", "కాల్ కట్ చేయండి"])("%s ends it", (x) => expect(callControl(x)).toBe("end"));
  it.each(["pardon?", "say that again please", "మళ్ళీ చెప్పు", "ఒకసారి మళ్లీ చెప్పండి"])("%s repeats", (x) => expect(callControl(x)).toBe("repeat"));
});

describe("the talk goes along", () => {
  it("opens beside the page that an answer opens", () => { executeUiActions([{ type: "navigate", route: "/app/markets", label: "Opened Markets" }], router, "/app/ask"); expect(router.push).toHaveBeenCalledWith("/app/markets"); expect(useAssistant.getState().drawerOpen).toBe(true); });
  it("a filter for another page opens that page first", () => { executeUiActions([{ type: "set_ui_control", target: "cashflow", patch: { scenario: "delayed" }, label: "x" }], router, "/app/today"); expect(router.push).toHaveBeenCalledWith("/app/money/cashflow"); expect(useAssistant.getState().pageControl.cashflow?.patch).toEqual({ scenario: "delayed" }); });
  it("a choice that holds everywhere opens nothing", () => { executeUiActions([{ type: "set_ui_control", target: "settings", patch: { fontSize: "large" }, label: "x" }], router, "/app/today"); expect(router.push).not.toHaveBeenCalled(); });
  it("a stopped question does not mark the next one as finished", async () => {
    const slow: ((x: unknown) => void)[] = []; api.turn.mockImplementation(() => new Promise((done) => slow.push(done)));
    const turn = (message: string) => runAssistantTurn({ message, currentRoute: "/app/ask", locale: "en", router, setLocale: () => {} });
    const first = turn("one"); cancelActiveAssistantTurn(); const second = turn("two");
    slow[0]!({ ok: true, reply: "late" }); await first; expect(useAssistant.getState().busy).toBe(true);
    slow[1]!({ ok: true, reply: "here", language: "en" }); await second; expect(useAssistant.getState().busy).toBe(false); expect(useAssistant.getState().messages.at(-1)?.text).toBe("here");
  });
});

describe("the map does what is asked, or says that it cannot", () => {
  it("pictures, shape and places", () => {
    expect(orderOf({ baseStyle: "satellite" })).toEqual({ view: "photo", not: [] });
    expect(orderOf({ enableLayers: ["sat_ndvi", "terrain_3d"], searchQuery: "Tenali" })).toEqual({ view: "crops", tilt: true, place: "Tenali", not: [] });
    expect(orderOf({ enableLayers: ["groundwater", "my_fields"] })).toEqual({ not: ["groundwater"] });
    expect(orderOf({ focusFieldQuery: "my field", searchQuery: "my field" })).toEqual({ field: "my field", not: [] });
  });
  it("addresses and page choices", () => {
    expect(orderOfPage({ mode: "field", selected: "fld-east" }, () => "East field")).toEqual({ field: "East field", not: [] });
    expect(orderOfPage({ selected: "mkt-guntur", layer: "water", view: "3d" }, () => undefined)).toEqual({ place: "guntur", view: "water", tilt: true, not: [] });
    for (const layer of ACTION_REGISTRY.find((r) => r.target === "maps")!.controls.layer!.split(" | ")) expect(orderOfPage({ layer }, () => undefined)).toEqual({ view: layer, not: [] });
  });
  it("finds the field that is meant", () => {
    const own = [{ name: "Canal side" }, { name: "Field 2" }];
    expect(fieldMeant(own, "my field")).toBe(own[0]); expect(fieldMeant(own, "canal")).toBe(own[0]); expect(fieldMeant(own, "second")).toBe(own[1]); expect(fieldMeant(own, "East field")).toBeUndefined(); expect(fieldMeant([], "default")).toBeUndefined();
  });
});
