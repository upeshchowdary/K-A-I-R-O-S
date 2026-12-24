/** The pages in a browser-like room: the result, one question at a time, and the words behind each rule. */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { Scheme } from "@/inside/help/Scheme";
import { Schemes } from "@/inside/help/Schemes";
import { useDemo } from "@/lib/store";
import { SCHEMES } from "@/lib/schemes/engine";

// the room has no layout and no dialogs of its own
class Seen { constructor(private go: (e: { isIntersecting: boolean }[]) => void) {} observe() { this.go([{ isIntersecting: true }]); } disconnect() {} unobserve() {} }
vi.stubGlobal("IntersectionObserver", Seen);
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };

const show = (el: React.ReactNode) => render(<I18nProvider initial="en">{el}</I18nProvider>);
const known = () => useDemo.getState().schemeFacts._known;
const say = (a: Record<string, string | boolean>) => useDemo.setState({ schemeFacts: { _known: a } });
const rows = () => document.querySelectorAll('a[href^="/app/schemes/"]');
const group = (name: RegExp) => screen.getByRole("heading", { name }).closest("section")!;
const result = () => document.getElementById("result")!.textContent!;

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-24T06:00:00Z")); say({}); useDemo.setState({ checklist: {} }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("list page", () => {
  it("starts with one question and no yes for anybody", () => {
    show(<Schemes />);
    expect(screen.getByRole("heading", { name: "Whose land do you farm?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not sure" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /These may fit you/ })).toBeNull();
    expect(rows()).toHaveLength(SCHEMES.length);
  });
  it("one answer sorts the list, moves to the next question and is kept", () => {
    show(<Schemes />);
    fireEvent.click(screen.getByRole("button", { name: "Land I rent, or farm for a share" }));
    expect(known()).toEqual({ land_tenure: "TENANT" });
    expect(within(group(/These may fit you/)).getByText(/Kisan Credit Card/)).toBeTruthy();
    expect(within(group(/Not for you, and why/)).getByText("The land is not in your own name.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Whose land do you farm?" })).toBeNull();
    expect(document.activeElement?.id).toBe("ask-now"); // the keyboard follows to the next question
  });
  it("counts each scheme's rules in words, not only in lines", () => {
    say({ land_tenure: "TENANT" });
    show(<Schemes />);
    expect(within(group(/These may fit you/)).getByRole("img", { name: "1 of 1 rules met, 0 say no, 0 not known yet" })).toBeTruthy();
  });
  it("an answer can be changed, and all can be cleared", () => {
    say({ land_tenure: "TENANT" });
    show(<Schemes />);
    fireEvent.click(screen.getByRole("button", { name: /My facts/ }));
    fireEvent.click(screen.getByRole("button", { name: /Whose land.*Change/ }));
    fireEvent.click(screen.getByRole("button", { name: "My own land, in my name" }));
    expect(known()).toEqual({ land_tenure: "OWNER" });
    fireEvent.click(screen.getByRole("button", { name: "Clear all my answers" }));
    expect(known()).toEqual({});
  });
  it("does not print a private answer in the list of facts", () => {
    say({ land_tenure: "TENANT", income_tax: "self" });
    show(<Schemes />);
    fireEvent.click(screen.getByRole("button", { name: /My facts/ }));
    expect(screen.queryByText("Yes, me")).toBeNull();
    expect(screen.getByText("Private, press to see")).toBeTruthy();
  });
  it("filters by type of help", () => {
    show(<Schemes />);
    fireEvent.change(screen.getByRole("combobox", { name: "Type of help" }), { target: { value: "pension" } });
    expect(rows()).toHaveLength(1);
  });
  it("says the office decides, and never that somebody gets a scheme", () => {
    say({ land_tenure: "TENANT" });
    const { container } = show(<Schemes />);
    expect(container.textContent).toContain("The office always decides, not KAIROS.");
    expect(container.textContent).toContain("This is not an approval and not a promise of money.");
  });
});

describe("detail page", () => {
  it("every scheme opens, with its official words behind it", () => {
    for (const s of SCHEMES) {
      const { container, unmount } = show(<Scheme id={s.id} />);
      expect(result(), s.id).toBeTruthy();
      fireEvent.click(screen.getAllByRole("button", { name: /^Official words/ })[0]!);
      expect(document.querySelector('dialog a[href^="https://"]'), s.id).toBeTruthy();
      expect(document.querySelector("dialog blockquote")!.textContent, s.id).toBeTruthy();
      expect(container.textContent).not.toMatch(/undefined|\{\w+\}|NaN/);
      unmount();
    }
  });
  it("every scheme says that nobody has checked how the rules were written, and counts nothing by hand", () => {
    for (const s of SCHEMES) {
      const { container, unmount } = show(<Scheme id={s.id} />);
      expect(container.textContent, s.id).toContain("Nobody from the government, and no expert, has checked how we wrote these rules.");
      unmount();
    }
    show(<Schemes />);
    expect(document.body.textContent).toContain(`rules of ${SCHEMES.filter((s) => s.mode === "checked").length} schemes`);
  });
  it("shows why a tenant is out, and what to do about insurance papers", () => {
    say({ land_tenure: "TENANT", has_land_or_lease_paper: false });
    const { container } = show(<Scheme id="crop-insurance" />);
    expect(result()).toContain("One rule says no");
    expect(container.textContent).toContain("ask the village secretariat for a Crop Cultivator Rights Card");
    expect(document.querySelector('a[href="tel:14447"]')).toBeTruthy();
  });
  it("a rule can be pressed to answer it, and it then says so", () => {
    say({ land_tenure: "TENANT" });
    show(<Scheme id="cultivator-card" />);
    const rule = screen.getAllByRole("button", { name: /The land owner agrees to sign/ })[0]!;
    expect(rule.textContent).toContain("Not known yet");
    fireEvent.click(rule);
    fireEvent.click(within(document.querySelector("dialog")!).getByRole("button", { name: "Yes" }));
    expect(known()).toMatchObject({ land_owner_agrees: true });
    expect(document.getElementById(rule.id)!.textContent).toContain("Met");
  });
  it("land bought after 2019: no yes, no no, and the page says why", () => {
    say({ land_tenure: "OWNER", land_name_since: "OTHER_LATER", family_already_gets_pmkisan: false, income_tax: "none", government_job: "none", family_pension_10000: false, high_post: "none", professional: "none", institution: "none", nri: "none" });
    const { unmount } = show(<Scheme id="pm-kisan" />);
    expect(result()).toContain("Only the office can tell you");
    expect(result()).toContain("The PM-KISAN website still holds back money in such cases");
    unmount();
    show(<Schemes />);
    // the list gives the same reason, not a general "ask the office"
    expect(screen.getByText(/bought, gifted or divided after 1 February 2019\. .*Only the office can tell you\.$/)).toBeTruthy();
  });
  it("warns that the usual Rabi day has passed next to a yes", () => {
    say({ land_tenure: "TENANT", has_land_or_lease_paper: true, crop_on_insurance_list: true });
    show(<Scheme id="crop-insurance" />);
    expect(result()).toContain("You seem to meet the rules we read");
    expect(result()).toContain("This is not an approval and not a promise of money.");
    expect(result()).toMatch(/usual last day for Rabi was 15 Dec/);
  });
  it("marks the sample farm's land and asks for the farmer's own", () => {
    say({ land_tenure: "OWNER", land_name_since: "BY_FEB_2019", farmer_age_years: "30", in_other_pension_scheme: false });
    const { container } = show(<Scheme id="pm-kmy" />);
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
    const before = show(<Scheme id="kisan-credit-card" />);
    expect(before.container.textContent).toContain("New rules start on 1 Jan 2027");
    before.unmount();
    vi.setSystemTime(new Date("2026-12-31T18:30:00Z"));
    const after = show(<Scheme id="kisan-credit-card" />);
    expect(after.container.textContent).toContain("Loans up to ₹2 lakh without land or gold as security");
    expect(after.container.textContent).not.toContain("New rules start on");
  });
  it("old rules stop giving a result", () => {
    say({ land_tenure: "TENANT" });
    vi.setSystemTime(new Date("2027-04-24T06:00:00Z"));
    show(<Scheme id="kisan-credit-card" />);
    expect(result()).toContain("Must be checked again");
    expect(result()).not.toContain("You seem to meet");
  });
  it("papers can be ticked, and stay ticked", () => {
    show(<Scheme id="pm-kisan" />);
    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
    expect(useDemo.getState().checklist["pm-kisan"]).toEqual(["0"]);
  });
});
