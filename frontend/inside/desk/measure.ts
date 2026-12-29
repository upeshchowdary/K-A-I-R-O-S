/** What each of the five figures looks like over time: its line, its places to stop, its answer in one sentence. The big chart and the phone's opening card both read from here. */
import type { Words } from "@/lib/i18n/pages";
import { fill, rupee, shortDay } from "../words";
import type { Books, Point } from "./data";
import { DAY, T, TONE } from "./look";
import type { Series } from "./parts";

export type Measure = "profit" | "sold" | "spent" | "cash" | "loan";
export const MEASURES: Measure[] = ["profit", "sold", "spent", "cash", "loan"];
export type Stop = Point & { plan: boolean };

export function readMeasure(b: Books, m: Measure, today: string, d: Words) {
  const t = d.inside.desk.chart;
  const ahead = m === "cash" || m === "loan";
  const tone: string = m === "profit" ? (b.now < 0 ? TONE.loss : TONE.profit) : ahead ? TONE.cash : TONE[m];
  const [done, plan, now]: [Point[], Point[], number] = m === "sold" ? [b.sales, b.salesAhead, b.sold] : m === "spent" ? [b.spends, b.spendsAhead, b.spent] : ahead ? [b.cash, [], b.inHand] : [b.profit, b.planned, b.now];
  const end = plan.at(-1) ?? null;
  const part = b.parts.toSorted((x, y) => y.spent - x.spent)[0];
  const note = !b.entries.length && !ahead ? t.zero
    : m === "profit" ? (b.since && end ? fill(t.profit, { since: shortDay(b.since), end: rupee(end.value) }) : fill(t.profitOnly, { now: rupee(b.now) }))
    : m === "sold" ? (b.sold ? fill(b.planSold ? t.sold : t.soldOnly, { q: b.quintal, avg: rupee(b.sold / b.quintal), more: rupee(b.planSold) }) : t.zero)
    : m === "spent" ? fill(b.planSpent && part ? t.spent : t.spentOnly, { now: rupee(b.spent), part: part ? d.inside.desk.costs.parts[part.id]! : "", n: part ? Math.round((part.spent / b.spent) * 100) : 0, more: rupee(b.planSpent) })
    : m === "loan" && b.loan ? fill(b.loan.covered ? t.loan : t.loanNo, { have: rupee(b.loan.have), need: rupee(b.loan.amount), day: shortDay(b.loan.day) })
    : fill(t.cash, { low: rupee(b.low.value), day: shortDay(b.low.day) });
  let series: Series[], stops: Stop[], full: [number, number];
  if (ahead) {
    const pts = done.map((p) => ({ x: T(p.day), y: p.value }));
    pts.push({ x: pts.at(-1)!.x + 4 * DAY, y: pts.at(-1)!.y }); // room to see where the last payment leaves the farm
    series = [{ id: "cash", tone, stairs: true, area: true, points: pts }];
    stops = done.map((p) => ({ ...p, plan: p.day > today }));
    full = [pts[0]!.x, pts.at(-1)!.x];
  } else {
    const first = b.entries.at(-1)?.day ?? today;
    const past = [{ x: T(first), y: 0 }, ...done.map((p) => ({ x: T(p.day), y: p.value })), { x: T(today), y: now }];
    const next = plan.length ? [{ x: T(today), y: now }, ...plan.map((p) => ({ x: T(p.day), y: p.value }))] : [];
    series = [{ id: `${m}-done`, tone, stairs: true, area: true, under: TONE.loss, points: past }, ...(next.length ? [{ id: `${m}-plan`, tone, stairs: true, dash: true, points: next }] : [])];
    stops = [...done.map((p) => ({ ...p, plan: false })), ...plan.map((p) => ({ ...p, plan: true }))];
    full = [T(`${first.slice(0, 7)}-01`), Math.max(T(today), T(b.planned.at(-1)?.day ?? today)) + 3 * DAY];
  }
  return { ahead, tone, now: m === "loan" ? (b.loan?.amount ?? 0) : now, done, plan, end, note, series, stops, full };
}
