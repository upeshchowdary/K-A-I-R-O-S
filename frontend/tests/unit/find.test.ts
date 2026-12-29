import { describe, expect, it } from "vitest";
import { found } from "@/inside/desk/find";
import { PAGES } from "@/inside/help/places";
import { help } from "@/lib/i18n/inside-help";

const pages = PAGES.flatMap((g) => g.items).map(([id]) => ({ id, name: help.more.home.pages[id]![0], also: `${help.more.home.pages[id]![1]} ${help.more.home.words[id] ?? ""}` }));
const first = (q: string) => found(pages, q)[0]?.id;
describe("the search in the frame", () => {
  it("finds pages that are not in the menu, by name and by a farmer's own word", () => { expect(first("weather")).toBe("weather"); expect(first("rain")).toBe("weather"); expect(first("pension")).toBe("schemes"); expect(first(" Cash ")).toBe("cashflow"); expect(first("delete")).toBe("data"); });
  it("puts a name before a word about something else", () => { expect(found(pages, "money").slice(0, 2).map((p) => p.id)).toEqual(["money", "ledger"]); });
  it("shows the first pages before anything is typed, and nothing for nonsense", () => { expect(found(pages, "  ")).toHaveLength(8); expect(found(pages, "zzqx")).toEqual([]); });
});
