/** Days, hours and rupees as people say them. */
const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...o, timeZone: "Asia/Kolkata" });
const long = f({ weekday: "long" });
const short = f({ weekday: "short" });
const date = f({ day: "numeric", month: "short" });
const full = f({ weekday: "long", day: "numeric", month: "long" });
const parts = f({ hour: "numeric", minute: "2-digit", hour12: false });
export const HOUR = 3_600_000;
export const dayIst = (t: number) => new Date(t + 5.5 * HOUR).toISOString().slice(0, 10);
export const istMs = (day: string, hour: number) => Date.parse(`${day}T00:00:00+05:30`) + hour * HOUR;
export const hourIst = (t: number) => { const [h, m] = parts.format(t).split(":").map(Number); return ((h ?? 0) % 24) + (m ?? 0) / 60; };
const gap = (t: number, now: number) => Math.round((Date.parse(dayIst(t)) - Date.parse(dayIst(now))) / 864e5);
/** Late means a day has gone by, the same on every page; a job of this morning is still today's. */
export const isLate = (t: number, now: number) => gap(t, now) < 0;
/** Land as it is said here: 2 acres 55 cents. */
export const landOf = (u: { acre: string; acres: string; cent: string; cents: string }, n: number) => { const c = Math.round(n * 100), a = Math.floor(c / 100), r = c % 100; return [...(a ? [fill(a === 1 ? u.acre : u.acres, { n: a })] : []), ...(r || !a ? [fill(r === 1 ? u.cent : u.cents, { n: r })] : [])].join(" "); };
export const dayWord = (t: number, now: number) => { const n = gap(t, now); return n === 0 ? "Today" : n === 1 ? "Tomorrow" : n > 1 && n < 7 ? long.format(t) : date.format(t); };
export const dayTag = (t: number, now: number) => { const n = gap(t, now); return n === 0 ? "Today" : n === 1 ? "Tomorrow" : n > 1 && n < 7 ? short.format(t) : date.format(t); };
export const fullDay = (t: number) => full.format(t).replace(",", "");
/** 7 am, 7:30 am, noon. */
export const clock = (t: number) => { const x = hourIst(t); const h = Math.floor(x); const m = Math.round((x - h) * 60); if (!m && h === 12) return "noon"; if (!m && h === 0) return "midnight"; return `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "am" : "pm"}`; };
export const rupee = (r: number) => `${Math.round(r) < 0 ? "−" : ""}₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.abs(Math.round(r)))}`;
/** The whole hour in India that a moment lies in. India is half an hour off the world's clock, so plain rounding lands on the half. */
export const hourStart = (t: number) => Math.floor((t + 5.5 * HOUR) / HOUR) * HOUR - 5.5 * HOUR;
export const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));
const at = (day: string) => Date.parse(day.slice(0, 10) + "T06:00:00+05:30");
const mon = f({ month: "short" });
export const shortDay = (day: string) => date.format(at(day));
export const monthShort = (day: string) => mon.format(at(day));
