/** Check a purchase in a browser-like room: a photographed pack fills the form, also the very first one. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NowProvider } from "@/grain/app/now";
import { Check } from "@/inside/supply/Check";
import { clearSupply, useSupply } from "@/inside/supply/store";
import { PESTICIDE_SAMPLE } from "@/lib/demo/eye";
import { I18nProvider } from "@/lib/i18n";

const push = vi.fn();
vi.mock("next/navigation", () => ({ usePathname: () => "/app/inputs/check", useRouter: () => ({ push, replace() {} }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/data/eye", async (real) => ({ ...(await real<object>()), prepare: async () => ({ quality: { ok: true }, previewUrl: "blob:x" }), readPhoto: async () => ({ status: "ok", data: { answer: PESTICIDE_SAMPLE }, source: { id: "eye-live" } }) }));
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} unobserve() {} });
URL.revokeObjectURL = () => {};
Object.assign(globalThis, { scrollTo() {} });

beforeEach(clearSupply);
afterEach(cleanup);

const photograph = () => { render(<NowProvider initial={Date.parse("2026-12-29T06:00:00Z")} still><I18nProvider initial="en"><Check /></I18nProvider></NowProvider>); fireEvent.change(document.querySelectorAll("input[type=file]")[1]!, { target: { files: [new File(["x"], "pack.jpg", { type: "image/jpeg" })] } }); };

it("the first pack ever photographed is the product in the form", async () => {
  photograph();
  await waitFor(() => expect((screen.getByRole("combobox", { name: "Product" }) as HTMLSelectElement).value).toBe("pack"));
  expect(useSupply.getState().draft?.productId).toBe("pack");
  // a weight nobody read is asked for, never made up
  fireEvent.click(screen.getByRole("button", { name: "Check it" })); expect(useSupply.getState().checks).toEqual([]);
  fireEvent.change(screen.getByRole("textbox", { name: "Weight printed on one pack" }), { target: { value: "120" } }); fireEvent.change(screen.getByRole("textbox", { name: "Price for all the packs" }), { target: { value: "300" } });
  // two quick taps are one check, and its answer needs no page from the server
  const go = screen.getByRole("button", { name: "Check it" }); fireEvent.click(go); fireEvent.click(go);
  expect(useSupply.getState().checks).toHaveLength(1); expect(location.search).toBe(`?past=${useSupply.getState().checks[0]!.id}`); expect(push).not.toHaveBeenCalled();
});
