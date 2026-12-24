/** The pages in a browser-like room: the result, one question at a time, and the words behind each rule. */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { SchemeBoard } from "@/components/schemes/Board";
import { SchemeDetail } from "@/components/schemes/Detail";
import { useDemo } from "@/lib/store";
import { SCHEMES } from "@/lib/schemes/engine";

const show = (el: React.ReactNode) => render(<I18nProvider initial="en">{el}</I18nProvider>);
const known = () => useDemo.getState().schemeFacts._known;
const say = (a: Record<string, string | boolean>) => useDemo.setState({ schemeFacts: { _known: a } });

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-24T06:00:00Z")); say({}); useDemo.setState({ checklist: {} }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("list page", () => {
  it("starts with one question and no yes for anybody", () => {
    show(<SchemeBoard />);
    expect(screen.getByRole("heading", { name: "Whose land do you farm?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not sure" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /These may fit you/ })).toBeNull();
    expect(document.querySelectorAll(".sch-row")).toHaveLength(SCHEMES.length);
  });
  it("one answer sorts the list, moves to the next question and is kept", () => {
    show(<SchemeBoard />);
    fireEvent.click(screen.getByRole("button", { name: "Land I rent, or farm for a share" }));
    expect(known()).toEqual({ land_tenure: "TENANT" });
    const yes = screen.getByRole("heading", { name: /These may fit you/ }).closest("section")!;
    expect(within(yes).getByText(/Kisan Credit Card/)).toBeTruthy();
    const no = screen.getByRole("heading", { name: /Not for you, and why/ }).closest("section")!;
    expect(within(no).getByText("The land is not in your own name.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Whose land do you farm?" })).toBeNull();
    expect(document.activeElement?.id).toBe("sch-q-h"); // the keyboard follows to the next question
  });
  it("an answer can be changed, and all can be cleared", () => {
    say({ land_tenure: "TENANT" });
    show(<SchemeBoard />);
    fireEvent.click(screen.getByRole("button", { name: /Change: Whose land/ }));
    fireEvent.click(screen.getByRole("button", { name: "My own land, in my name" }));
    expect(known()).toEqual({ land_tenure: "OWNER" });
    fireEvent.click(screen.getByRole("button", { name: "Clear all my answers" }));
    expect(known()).toEqual({});
  });
  it("filters by type of help", () => {
    show(<SchemeBoard />);
    fireEvent.click(screen.getByRole("button", { name: "Pension" }));
    expect(document.querySelectorAll(".sch-row")).toHaveLength(1);
  });
});

describe("detail page", () => {
  it("every scheme opens, with a source link behind it", () => {
    for (const s of SCHEMES) {
      const { container, unmount } = show(<SchemeDetail id={s.id} />);
      expect(container.querySelector(".sch-result")?.textContent, s.id).toBeTruthy();
      expect(container.querySelector('.sch-src a[href^="https://"]'), s.id).toBeTruthy();
      expect(container.textContent).not.toMatch(/undefined|\{\w+\}|NaN/);
      unmount();
    }
  });
  it("shows why a tenant is out, and what to do about insurance papers", () => {
    say({ land_tenure: "TENANT", has_land_or_lease_paper: false });
    const { container } = show(<SchemeDetail id="crop-insurance" />);
    expect(container.querySelector(".sch-result")!.textContent).toContain("One rule says no");
    expect(container.textContent).toContain("ask the village secretariat for a Crop Cultivator Rights Card");
    expect(screen.getByText("14447")).toBeTruthy();
  });
  it("land bought after 2019: no yes, no no, and the page says why", () => {
    say({ land_tenure: "OWNER", land_name_since: "OTHER_LATER", family_already_gets_pmkisan: false, income_tax: "none", government_job: "none", family_pension_10000: false, high_post: "none", professional: "none", institution: "none", nri: "none" });
    const { container, unmount } = show(<SchemeDetail id="pm-kisan" />);
    expect(container.querySelector(".sch-result")!.textContent).toContain("Only the office can tell you");
    expect(container.textContent).toContain("The PM-KISAN website still holds back money in such cases");
    unmount();
    show(<SchemeBoard />);
    // the list gives the same reason, not a general "ask the office"
    expect(screen.getByText(/bought, gifted or divided after 1 February 2019\. .*Only the office can tell you\.$/)).toBeTruthy();
  });
  it("warns that the usual Rabi day has passed next to a yes", () => {
    say({ land_tenure: "TENANT", has_land_or_lease_paper: true, crop_on_insurance_list: true });
    const { container } = show(<SchemeDetail id="crop-insurance" />);
    const top = container.querySelector(".sch-result")!.textContent!;
    expect(top).toContain("You seem to meet the rules we read");
    expect(top).toMatch(/usual last day for Rabi was 15 Dec/);
  });
  it("marks the sample farm's land and asks for the farmer's own", () => {
    say({ land_tenure: "OWNER", land_name_since: "BY_FEB_2019", farmer_age_years: "30", in_other_pension_scheme: false });
    const { container } = show(<SchemeDetail id="pm-kmy" />);
    expect(container.textContent).toContain("Sample farm, not counted");
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "two" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toMatch(/number of acres/);
    fireEvent.change(box, { target: { value: "2.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((known() as Record<string, string>).own_land_acres).toBe("2.5");
    expect(container.textContent).toContain("you would pay ₹105 a month");
  });
  it("the crop loan page changes on 1 January 2027", () => {
    say({ land_tenure: "TENANT" });
    const before = show(<SchemeDetail id="kisan-credit-card" />);
    expect(before.container.textContent).toContain("New rules start on 1 Jan 2027");
    before.unmount();
    vi.setSystemTime(new Date("2026-12-31T18:30:00Z"));
    const after = show(<SchemeDetail id="kisan-credit-card" />);
    expect(after.container.textContent).toContain("Loans up to ₹2 lakh without land or gold as security");
    expect(after.container.textContent).not.toContain("New rules start on");
  });
  it("old rules stop giving a result", () => {
    say({ land_tenure: "TENANT" });
    vi.setSystemTime(new Date("2027-04-24T06:00:00Z"));
    const { container } = show(<SchemeDetail id="kisan-credit-card" />);
    expect(container.querySelector(".sch-result")!.textContent).toContain("Must be checked again");
    expect(container.querySelector(".sch-result")!.textContent).not.toContain("You seem to meet");
  });
  it("papers can be ticked", () => {
    show(<SchemeDetail id="pm-kisan" />);
    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
    expect(useDemo.getState().checklist["pm-kisan"]).toEqual(["0"]);
  });
});
