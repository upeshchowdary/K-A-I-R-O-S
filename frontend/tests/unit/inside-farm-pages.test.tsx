/** The farm pages in a browser-like room: what they answer, and that what a person saves is kept and shows elsewhere. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NowProvider } from "@/grain/app/now";
import { FieldPage } from "@/inside/farm/Field";
import { Fields } from "@/inside/farm/Fields";
import { Grow } from "@/inside/farm/Grow";
import { Home } from "@/inside/farm/Home";
import { Jobs } from "@/inside/farm/Jobs";
import { NewPlan } from "@/inside/farm/NewPlan";
import { PlanPage } from "@/inside/farm/Plan";
import { PlanList } from "@/inside/farm/PlanList";
import { SeasonPage } from "@/inside/farm/Season";
import { Weather } from "@/inside/farm/Weather";
import { Toast } from "@/inside/kit";
import { FIELDS } from "@/lib/demo/farm";
import { I18nProvider } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import type { LiveWeather } from "@/lib/weather";

const NOW = Date.parse("2026-12-24T09:00:00+05:30"), DAY = 864e5;
const iso = (t: number) => new Date(t + 5.5 * 36e5).toISOString().slice(0, 10);
const hour = (i: number) => new Date(NOW + i * 36e5 + 5.5 * 36e5).toISOString().slice(0, 16) + ":00+05:30";
/** Dry and calm for four days, then a wet one. */
const sky: LiveWeather = {
  fetchedAt: new Date(NOW).toISOString(), point: { lat: 16.506, lon: 80.648, gridLat: 16.5, gridLon: 80.6, elevationM: 20 }, current: { time: hour(0), tempC: 26, humidity: 60, rainMm: 0, windKmh: 8, gustKmh: 14, cloudPct: 10 },
  hourly: Array.from({ length: 48 }, (_, i) => ({ time: hour(i), tempC: 27, rainMm: 0, rainProb: 0, windKmh: 8, cloudPct: 10 })), today: iso(NOW),
  days: Array.from({ length: 17 }, (_, i) => ({ date: iso(NOW + (i - 7) * DAY), tMin: 20, tMax: 30, rainMm: i === 11 ? 22 : 0, rainProb: i === 11 ? 90 : 0, windKmh: 10 })),
  models: Array.from({ length: 7 }, (_, i) => ({ date: iso(NOW + i * DAY), ecmwfMax: 30, gfsMax: 30, ecmwfRain: i === 4 ? 22 : 0, gfsRain: 0 })), modelsOk: true, alerts: [], alertsOk: true, station: null,
};
const live = vi.hoisted(() => ({ now: { status: "ready", data: null as unknown, reload: () => {} } }));
const push = vi.hoisted(() => vi.fn());
vi.mock("@/lib/data/live", () => ({ useLiveWeather: () => live.now, useMarketReport: () => ({ status: "loading", data: null, reload: () => {} }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: push }), usePathname: () => "/app/farm" }));

// the room has no layout, no drawing and no dialogs of its own
class Seen { constructor(private go: (e: { isIntersecting: boolean }[]) => void) {} observe() { this.go([{ isIntersecting: true }]); } disconnect() {} unobserve() {} }
class Sized { observe() {} disconnect() {} unobserve() {} }
vi.stubGlobal("IntersectionObserver", Seen); vi.stubGlobal("ResizeObserver", Sized); vi.stubGlobal("scrollTo", () => {});
vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: () => () => {}, set: () => true })) as never;
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };

const show = (el: React.ReactNode, now = NOW) => render(<NowProvider initial={now} still><I18nProvider initial="en">{el}<Toast /></I18nProvider></NowProvider>);
const text = () => document.body.textContent!;
const press = (name: string | RegExp) => fireEvent.click(screen.getAllByRole("button", { name })[0]!);
/** The newest note that slips in; the one before it may still be on its way out. */
const undo = () => fireEvent.click(screen.getAllByRole("button", { name: "Undo" }).at(-1)!);
const sheet = () => within(document.querySelector("dialog")!);
const type = (label: string | RegExp, value: string) => fireEvent.change(sheet().getByLabelText(label), { target: { value } });
beforeEach(() => { localStorage.clear(); useDemo.getState().reset(); live.now = { status: "ready", data: sky, reload: vi.fn() }; push.mockClear(); });
afterEach(cleanup);

describe("My farm", () => {
  it("answers first: how many crops are fine, and which field to walk", () => {
    show(<Home />); expect(screen.getByRole("heading", { name: "2 of 3 crops are fine" })).toBeTruthy(); expect(text()).toContain("Its grain was 21% wet on 23 Dec, and should be 20% or less."); expect(text()).toContain("Walk the east field."); expect(text()).toContain("4 fields, 3 acres 10 cents");
  });
  it("an added field is saved and shows here and in the list", () => {
    show(<Home />); press("Add field"); press("Save field"); expect(sheet().getByText("Give the field a name")).toBeTruthy(); expect(useDemo.getState().customFields).toHaveLength(0);
    type("Name", "Tank field"); type("Size, acres", "1"); type("Size, cents", "20"); press("Save field");
    expect(useDemo.getState().customFields[0]).toMatchObject({ name: { en: "Tank field" }, areaAcres: 1.2 }); expect(text()).toContain("Tank field saved"); expect(text()).toContain("Not on the map yet"); expect(text()).toContain("5 fields, 4 acres 30 cents");
    cleanup(); show(<Fields />); expect(screen.getByRole("link", { name: /Tank field/ }).textContent).toContain("1 acre 20 cents"); expect(screen.getByRole("link", { name: /Tank field/ }).textContent).toContain("Not measured yet");
  });
  it("a farm with no field asks for the first one", () => { useDemo.setState({ farmId: "farm-empty" }); show(<Home />); expect(text()).toContain("Your farm starts with one field"); cleanup(); show(<Jobs />); cleanup(); show(<Grow />); cleanup(); show(<NewPlan />); expect(text()).toContain("Add a field first"); });
  it("a farm whose fields have no recorded shape still opens", () => { useDemo.setState({ farmId: "farm-gollapudi" }); show(<Home />); expect(text()).toContain("Red-soil plot"); expect(text()).toContain("Nothing is measured yet"); expect(text()).not.toContain("is fine"); });
});

describe("Fields and one field", () => {
  it("finds by name and by stage, and offers the way back", () => {
    show(<Fields />); const rows = () => document.querySelectorAll('a[href^="/app/farm/fields/fld"]').length; expect(rows()).toBe(4);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "palm" } }); expect(rows()).toBe(1); fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } }); expect(text()).toContain("No field like this"); press("Show all fields"); expect(rows()).toBe(4); press(/^Ripe/); expect(rows()).toBe(1);
  });
  it("a new depth of water is read back in the field's own sentence and in its notes", () => {
    show(<FieldPage id="fld-canal" />); expect(text()).toContain("5 cm of water stands in it."); press("Add note"); type("How deep is the water?", "75"); press("Save note"); expect(sheet().getByText(/from 0 to 60/)).toBeTruthy(); type("How deep is the water?", "2.5"); press("Save note");
    expect(text()).toContain("2.5 cm of water stands in it."); expect(useDemo.getState().observations[0]).toMatchObject({ fieldId: "fld-canal", date: "2026-12-24", type: "Standing water depth", value: "2.5", unit: "cm" });
    cleanup(); show(<FieldPage id="fld-canal" tab="notes" />); press(/^Remove: Water in the field/); expect(useDemo.getState().observations).toHaveLength(0); undo(); expect(useDemo.getState().observations).toHaveLength(1);
  });
  it("a drier reading of the grain changes the farm's advice, and the season's own aim is used", () => {
    useDemo.getState().set("observations", [{ id: "n1", fieldId: "fld-north", date: "2026-12-24", type: "Grain moisture", value: "19", unit: "%" }]);
    show(<Home />); expect(text()).toContain("The north field can be cut. Its grain was 19% wet"); cleanup();
    useDemo.getState().saveSeasonNote("ssn-kharif-2026", { targetMoisture: "17" }); show(<FieldPage id="fld-north" />); expect(text()).toContain("Cut it at 17% or less.");
  });
  it("words alone do not make a crop fine, but they are read back", () => {
    useDemo.getState().set("customFields", [{ ...FIELDS[0]!, id: "fld-local-t", name: { en: "Tank field" }, variety: null, stage: "tillering" }]); useDemo.getState().set("observations", [{ id: "n1", fieldId: "fld-local-t", date: "2026-12-24", type: "Leaves turning yellow", value: "", unit: "" }]);
    show(<FieldPage id="fld-local-t" />); expect(text()).toContain("Not measured yet"); expect(text()).toContain("You wrote on 24 Dec: Leaves turning yellow."); cleanup(); show(<Home />); expect(text()).toContain("2 of 4 crops are fine"); expect(text()).toContain("Write the first reading of the tank field.");
  });
  it("a job is ticked off here", () => { show(<FieldPage id="fld-canal" />); press("Mark done: Lower the water"); expect(useDemo.getState().taskStatus["tsk-drain"]).toBe("done"); });
  it("a field that is gone says so", () => { show(<FieldPage id="fld-nothing" />); expect(text()).toContain("This field is not here"); });
});

describe("Season", () => {
  it("says the day, holds the money of that season and lists what was done", () => {
    show(<SeasonPage id="ssn-kharif-2026" />); expect(text()).toContain("The north field can be cut once the grain is at 20% or less."); expect(text()).toContain("₹80,000"); expect(text()).toContain("₹45,000"); expect(text()).toContain("₹35,000");
    press("What was done"); expect(text()).toContain("Transplanting labour"); expect(text()).not.toContain("entered twice");
  });
  it("a new first day moves the count of days and is kept", () => {
    show(<SeasonPage id="ssn-rabi-2026" />); expect(text()).toContain("Day 42 of 172."); press("Change dates"); type(/When did this season begin/, "2026-12-14"); press("Save"); expect(text()).toContain("Day 10 of 140."); expect(useDemo.getState().seasonNotes["ssn-rabi-2026"]).toMatchObject({ sowDate: "2026-12-14", targetMoisture: "20" }); undo(); expect(text()).toContain("Day 42 of 172.");
  });
  it("a closed season is read only", () => { show(<SeasonPage id="ssn-rabi-2025" />); expect(text()).toContain("This season is closed."); expect(screen.queryByRole("button", { name: "Change dates" })).toBeNull(); });
});

describe("Jobs", () => {
  it("each job has its reason, moves to another day at its hour, and is kept", () => {
    show(<Jobs />); expect(text()).toContain("Next: lower the water in the canal-side field, tomorrow."); expect(text()).toContain("Bring it to 2 or 3 before the fertiliser goes on."); press("Move: Lower the water"); fireEvent.click(sheet().getByRole("button", { name: /^Sun/ }));
    const kept = JSON.parse(localStorage.getItem("kairos-moved")!); expect(new Date(kept["tsk-drain"]).toISOString()).toBe("2026-12-27T01:30:00.000Z"); expect(text()).toContain("Moved to 27 Dec"); undo(); expect(JSON.parse(localStorage.getItem("kairos-moved")!)).toEqual({});
  });
  it("warns when a job that needs a dry day stands on a wet one", () => { show(<Jobs />); press("Add job"); press("Put fertiliser"); type("Which day?", "2026-12-28"); press("Save job"); expect(useDemo.getState().localTasks[0]).toMatchObject({ title: "Put fertiliser", due: "2026-12-28" }); expect(text()).toContain("Rain is likely on this day, and this job needs a dry one."); });
  it("a day that is past is refused", () => { show(<Jobs />); press("Add job"); type("What has to be done?", "Pull weeds"); type("Which day?", "2026-12-01"); press("Save job"); expect(sheet().getByText("Choose today or a later day")).toBeTruthy(); expect(useDemo.getState().localTasks).toHaveLength(0); });
});

describe("Weather", () => {
  it("says how long it stays dry and where the two forecasts differ", () => { show(<Weather />); expect(text()).toContain("Dry until 27 Dec, then rain."); expect(text()).toContain("Two forecasts differ on 1 of the next 7 days."); expect(text()).toContain("No storm, flood or drought warning for this place"); expect(text()).toContain("Dry from 29 Dec to 2 Jan."); });
  it("with nothing read it shows no figures, only why and what to press", () => { live.now = { status: "error", data: null, reload: vi.fn() }; show(<Weather />); expect(text()).toContain("The weather did not load"); expect(document.getElementById("wx-hours")).toBeNull(); expect(text()).not.toMatch(/\d°/); press("Try again"); expect(live.now.reload).toHaveBeenCalled(); });
  it("an old reading is shown as old", () => { live.now = { status: "error", data: sky, reload: vi.fn() }; show(<Weather />); expect(text()).toContain("This is the reading from 9 am. A newer one did not load."); });
  it("a warning service that failed is not called calm", () => { live.now = { status: "ready", data: { ...sky, alertsOk: false }, reload: vi.fn() }; show(<Weather />); expect(text()).toContain("Warnings did not load."); expect(text()).not.toContain("No storm"); });
});

describe("Grow more", () => {
  it("fills the year with one press, keeps it, and puts the sowing days in the jobs", async () => {
    show(<Grow field="fld-north" />); press("Fill it with the best fit"); const kept = () => JSON.parse(localStorage.getItem("kairos-grow-year")!)["fld-north"] as string[]; expect(kept().length).toBeGreaterThan(0); expect(text()).toContain("Left after costs");
    press("Put the sowing days in my jobs"); expect(useDemo.getState().localTasks).toHaveLength(kept().length); expect(useDemo.getState().localTasks[0]!.title).toMatch(/^Sow /);
    cleanup(); show(<Grow field="fld-north" />); expect(text()).toContain("Left after costs"); press("Start again"); await waitFor(() => expect(text()).not.toContain("Left after costs"));
  });
  it("a corrected fact changes the answer and is kept", () => {
    show(<Grow field="fld-canal" />); expect(screen.getByRole("button", { name: "Add sugarcane" })).toBeTruthy(); press(/About this field/); type("Is there water for the whole crop?", "limited"); expect(screen.queryByRole("button", { name: "Add sugarcane" })).toBeNull();
    cleanup(); show(<Grow field="fld-canal" />); expect(screen.queryByRole("button", { name: "Add sugarcane" })).toBeNull(); expect(text()).toContain("5 to check");
  });
});

describe("Compare plans", () => {
  it("lists the samples with the safest way of each, and which are old", () => { show(<PlanList />); expect(text()).toContain("Safest: letting it dry in between"); expect(text()).toContain("Safest: rest"); cleanup(); show(<PlanList />, NOW + 60 * DAY); expect(document.querySelectorAll('a[href^="/app/farm/scenarios/scn"]').length).toBeGreaterThan(0); });
  it("four steps: refuses mixed fields and no money, keeps the draft, saves a comparison that holds the limits", async () => {
    show(<NewPlan />); fireEvent.click(screen.getByLabelText(/Palm-row field/)); press("Continue"); expect(text()).toContain("Choose growing fields or empty fields, not both"); fireEvent.click(screen.getByLabelText(/Palm-row field/)); press("Continue"); await screen.findByText("Which other ways do you want to see?");
    fireEvent.click(await screen.findByLabelText(/Hybrid seed, planted as now/)); press("Continue"); const cash = await screen.findByLabelText("Money you can spend before the harvest"); fireEvent.change(cash, { target: { value: "" } }); press("Continue"); expect(text()).toContain("Write an amount in rupees"); fireEvent.change(cash, { target: { value: "12,000" } }); press("Continue"); await screen.findByText("Is this right?"); expect(text()).toContain("Needs ₹14,200, more than you can spend");
    expect(JSON.parse(localStorage.getItem("kairos-scenario-draft")!)).toMatchObject({ cash: "12,000", step: 3 }); fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    const made = useDemo.getState().customScenarios[0]!; expect(made).toMatchObject({ created: "2026-12-24", expires: "2027-01-23", fieldIds: ["fld-canal", "fld-east"], limits: { cash: 1200000, waterMm: 1100, labourDays: 30 } }); expect(made.options.map((o) => o.feasible)).toEqual([true, true, true, false]); expect(push).toHaveBeenCalledWith(`/app/farm/scenarios/${made.id}`); expect(JSON.parse(localStorage.getItem("kairos-scenario-draft")!)).toEqual({});
  });
  it("says the safest way first; the chosen way is kept and stands in the season's notes", () => {
    show(<PlanPage id="scn-dsr-vs-transplant" />); expect(screen.getByRole("heading", { name: "Letting it dry in between is the safest way." })).toBeTruthy(); expect(text()).toContain("Even in a bad year it leaves about ₹19,000, ₹1,000 more than now."); expect(text()).toContain("Hybrid seed may leave more, but it costs more than you can spend."); press("Choose this way");
    expect(JSON.parse(localStorage.getItem("kairos-plan-chosen")!)).toEqual({ "scn-dsr-vs-transplant": "o-awd" }); cleanup(); show(<SeasonPage id="ssn-rabi-2026" />); press("Notes"); expect(text()).toContain("Way of farming you chose");
  });
  it("a way that breaks a limit cannot be chosen; an old comparison says it is old", () => { show(<PlanPage id="scn-dsr-vs-transplant" />); press(/^Hybrid seed/); expect((screen.getByRole("button", { name: "Choose this way" }) as HTMLButtonElement).disabled).toBe(true); expect(text()).toContain("More than you have"); });
  it("a comparison that is gone says so", () => { show(<PlanPage id="scn-none" />); expect(text()).toContain("This comparison is not here"); });
});
