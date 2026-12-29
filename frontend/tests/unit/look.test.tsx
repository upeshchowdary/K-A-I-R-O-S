/** The public pages read movement and text size without the farm's store. */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LOOK, Prefs } from "@/components/layout/Prefs";
import { useDemo } from "@/lib/store";

vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
beforeEach(() => localStorage.clear()); afterEach(cleanup);
const html = () => document.documentElement.dataset;
it("follows what Settings has written down, by the store's own key and names", () => { useDemo.setState({ motion: "reduced", fontSize: "large" }); render(<Prefs />); expect([html().motion, html().font]).toEqual(["reduced", "large"]); });
it("changes while the page is open", () => { useDemo.setState({ motion: null, fontSize: "normal" }); render(<Prefs />); expect(html().motion).toBe("full"); act(() => { useDemo.setState({ motion: "off" }); dispatchEvent(new Event(LOOK)); }); expect(html().motion).toBe("off"); });
it("is not upset by a broken note", () => { localStorage.setItem("kairos-demo", "{"); render(<Prefs />); expect([html().motion, html().font]).toEqual(["full", "normal"]); });
