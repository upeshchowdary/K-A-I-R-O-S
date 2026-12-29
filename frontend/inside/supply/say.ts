/** How the supply pages write money, weights and shop names. */
import { formatMoney, type Paise } from "@/lib/format";
import { fill, monthShort, shortDay } from "../words";
import type { Val } from "./judge";

export const money = (p: number) => formatMoney(p as Paise);
const n = (v: number, most = 3) => v.toLocaleString("en-IN", { maximumFractionDigits: most });
/** 700 g, 1.5 kg, 250 ml, 1 litre. */
export const weight = (g: number, wet = false) => (g < 1000 ? `${n(g)}\u00a0${wet ? "ml" : "g"}` : wet ? `${n(g / 1000)}\u00a0${g === 1000 ? "litre" : "litres"}` : `${n(g / 1000)}\u00a0kg`);
/** The samples call every shop a sample; the panel says so once instead. */
export const tidy = (name: string) => { const x = name.replace(/^Sample\s+/i, "").replace(/\s*\((synthetic|anonymous group request)[^)]*\)/i, "").replace(/\bsample\s+/gi, ""); return x.charAt(0).toUpperCase() + x.slice(1); };
export const month = (m: string) => `${monthShort(`${m}-15`)} ${m.slice(0, 4)}`;
/** Puts weights, money and days into a sentence the way they are said. */
export const tell = (s: string, v: Record<string, Val>, wet = false) => fill(s, { per: wet ? "litre" : "kg", ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === "string" ? (/^\d{4}-\d{2}-\d{2}$/.test(x) ? shortDay(x) : /^\d{4}-\d{2}$/.test(x) ? month(x) : x) : "g" in x ? weight(x.g, wet) : money(x.p)])) });
/** 2 bags, 30 kg: a share in the group's own unit. */
export const share = (v: number, unit: "bag" | "kg", t: { bag: string; bags: string; kg: string }) => fill(unit === "kg" ? t.kg : v === 1 ? t.bag : t.bags, { n: n(v) });
/** Another state of the page that is already here (its answer, another product): nothing is fetched for it, so it is there at once and also without a signal. */
export const turnTo = (url: string, how: "push" | "replace" = "push") => { history[how === "push" ? "pushState" : "replaceState"](null, "", url); if (how === "push") scrollTo(0, 0); };
/** Closes the open sheet the way its own button does: it slides out and the focus goes back to where it was. */
export const shutSheet = () => document.querySelector<HTMLButtonElement>("dialog[open] header button")?.click();
