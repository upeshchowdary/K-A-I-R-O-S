/** The colours that carry meaning in the charts, checked for colour-blind readers, and short forms of money and time. */
import { monthShort } from "../words";
export const TONE = { profit: "#157a4c", sold: "#2f6fde", spent: "#d9820f", cash: "#157a4c", loss: "#b4431f", soft: "#a9cdbb", softCost: "#f3d3a4", yard4: "#c2417c", grey: "#8d9994" } as const;
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const T = (day: string) => Date.parse(`${day.slice(0, 10)}T06:00:00+05:30`);
export const isoDay = (t: number) => new Date(t + 5.5 * HOUR).toISOString().slice(0, 10);
export const short = (v: number) => { const a = Math.abs(v), m = v < 0 ? "−" : ""; const n = (x: number, d = 1) => x.toLocaleString("en-IN", { maximumFractionDigits: d }); return a >= 100000 ? `${m}₹${n(a / 100000, 2)}L` : a >= 1000 ? `${m}₹${n(a / 1000)}k` : `${m}₹${n(a, 0)}`; };
/** Month names when the window is long, single days when it is short. */
export function dates(from: number, to: number, say: (day: string) => string) {
  const out: { at: number; text: string }[] = [];
  if (to - from < 80 * DAY) { for (let i = 0; i <= 4; i += 1) { const at = from + ((to - from) * i) / 4; out.push({ at, text: say(isoDay(at)) }); } return out; }
  const d = new Date(`${isoDay(from).slice(0, 7)}-01T00:00:00Z`);
  for (; T(d.toISOString()) <= to; d.setUTCMonth(d.getUTCMonth() + 1)) { const at = T(d.toISOString()); if (at >= from - 6 * HOUR) out.push({ at: Math.max(from, at), text: monthShort(d.toISOString().slice(0, 10)) }); }
  return out;
}
