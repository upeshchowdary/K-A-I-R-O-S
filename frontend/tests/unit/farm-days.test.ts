/** Days, hours and names on the farm pages: what a tired hand or a missing figure must not turn into advice. */
import { describe, expect, it, vi } from "vitest";
import { cropId } from "../../inside/farm/data";
import { goodDay, hourFor, longOf, stageOn, type Hour } from "../../inside/farm/sums";
import { factsOf } from "../../inside/farm/year";
import { aged } from "../../inside/land/own";
import { isLate, landOf } from "../../inside/words";
import { groundOf } from "../../lib/data/grow";
import { FIELDS } from "../../lib/demo/farm";
import { advise, plantPlans } from "../../lib/grow/engine";
import { fieldDaysOf, VARIETIES } from "../../lib/grow/varieties";
import { sprayOkHours } from "../../lib/maps/agro";
import { farmFields } from "../../lib/assistant/snapshot";
import { BARE, useDemo } from "../../lib/store";
import { normaliseForecast } from "../../lib/weather";

const IST = (x: string) => Date.parse(`${x}:00+05:30`);
/** Open-Meteo's answer for one day from midnight: `rainAt` is the hour whose figure holds the rain, which fell in the hour before it. */
const answer = (rainAt: number) => {
  const time = Array.from({ length: 48 }, (_, i) => `2026-12-${29 + Math.floor(i / 24)}T${String(i % 24).padStart(2, "0")}:00`), each = <T,>(f: (i: number) => T) => time.map((_, i) => f(i));
  return { latitude: 16.5, longitude: 80.6, elevation: 12, current: { time: "2026-12-29T00:00", temperature_2m: 22, relative_humidity_2m: 90, precipitation: 0, wind_speed_10m: 8, wind_gusts_10m: 12 },
    hourly: { time, temperature_2m: each(() => 27), precipitation: each((i) => (i === rainAt ? 4 : 0)), precipitation_probability: each((i) => (i === rainAt ? 90 : 0)), wind_speed_10m: each(() => 8), cloud_cover: each(() => 10) },
    daily: { time: ["2026-12-29"], temperature_2m_max: [30], temperature_2m_min: [21], precipitation_sum: [4], precipitation_probability_max: [90], wind_speed_10m_max: [12] } };
};

describe("rain belongs to the hour it falls in", () => {
  it("rain between 11 and noon stands at 11, and spraying needs three dry hours after its own hour", () => {
    const h = normaliseForecast(answer(12), { lat: 16.5, lon: 80.6 }, new Date(IST("2026-12-29T00:10"))).hourly;
    expect(h.find((x) => x.rainMm! > 0)!.time).toBe("2026-12-29T11:00:00+05:30");
    const ok = sprayOkHours(h.map((x) => ({ time: x.time.slice(0, 16), tempC: x.tempC, rainMm: x.rainMm, rainProbPct: x.rainProb, windKmh: x.windKmh ?? null })), "2026-12-29T00:00");
    expect(ok.map((x, i) => (x ? i : -1)).filter((i) => i >= 0 && i < 12)).toEqual([6, 7]); // begun at 8 and done by 9, it would have two dry hours
  });
  it("the map counts the rain in the same hour", async () => {
    vi.stubGlobal("fetch", async () => Response.json(answer(12)));
    const { GET } = await import("../../app/api/maps/weather/route"), got = await (await GET(new Request("https://x.test/api/maps/weather?lat=16.5&lon=80.6"))).json(); vi.unstubAllGlobals();
    expect(got.hours.find((x: { rainMm: number }) => x.rainMm > 0)).toMatchObject({ time: "2026-12-29T11:00", rainProbPct: 90 });
  });
  it("Ask KAIROS is told the stage of today, not that of the day the field was typed in", () => {
    const sown = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10), f = { ...FIELDS[0]!, id: "typed", farmId: "farm-empty", crop: { en: "Paddy" }, variety: null, transplantDate: sown, stage: "nursery" } as (typeof FIELDS)[number];
    useDemo.setState({ ...BARE, customFields: [f] }); const told = farmFields().find((x) => x.id === "typed")!; useDemo.getState().reset();
    expect(told.stage).not.toBe("nursery"); expect(told.stage).toBe(stageOn("Paddy", undefined, sown, new Date(Date.now() + 19_800_000).toISOString().slice(0, 10)));
  });
  it("hours past the end of the forecast are not called good", () => {
    const hours: Hour[] = Array.from({ length: 13 }, (_, i) => ({ t: i, hour: i, temp: 27, rain: 0, mm: 0, wind: 8, cloud: 10 }));
    expect([9, 10].map((i) => hourFor("spray", hours, i))).toEqual(["good", "unknown"]); expect(hourFor("cut", hours, 11)).toBe("unknown"); expect(hourFor("dry", hours, 11)).toBe("unknown");
    hours[11] = { ...hours[11]!, mm: null, rain: null }; expect(hourFor("spray", hours, 9)).toBe("unknown");
  });
});

describe("days", () => {
  it("a year typed wrong is no day", () => { for (const x of ["0026-09-20", "20261-01-01", "", "2027-01-01"]) expect(goodDay(x, "2026-01-01", "2026-12-29"), x).toBe(false); expect(goodDay("2026-12-29", "2026-01-01", "2026-12-29")).toBe(true); });
  it("late begins at midnight in India, not twelve hours after the job", () => {
    expect(isLate(IST("2026-12-29T07:00"), IST("2026-12-29T23:59"))).toBe(false); expect(isLate(IST("2026-12-28T18:00"), IST("2026-12-29T00:05"))).toBe(true); expect(isLate(IST("2026-12-31T18:00"), IST("2027-01-01T00:01"))).toBe(true);
  });
  it("a field saved in September is ripe by the end of December", () => {
    const f = { ...FIELDS[0]!, crop: { en: "Paddy" }, variety: { en: "mtu-1010" }, transplantDate: "2026-09-20", stage: "tillering" as const };
    expect(aged(f, "2026-10-01").stage).toBe("tillering"); expect(aged(f, "2026-12-29").stage).toBe("mature");
    expect(aged({ ...f, crop: { en: "Cotton" } }, "2026-12-29").stage).toBe("tillering"); expect(aged({ ...f, stage: "harvested" }, "2026-12-29").stage).toBe("harvested");
    expect(stageOn(null, "", null, "2026-12-29")).toBe("fallow"); expect(stageOn("Paddy", "", null, "2026-12-29")).toBe("tillering");
  });
  it("a paddy variety is known however it is written, and its days follow the variety list", () => {
    expect(["MTU 1010", "mtu1010", "MTU-1010 (certified)", "Samba Mahsuri", "Swarna", "", "my own seed"].map(longOf)).toEqual([95, 95, 95, 125, 125, 110, 110]);
    for (const v of VARIETIES.filter((x) => x.crop === "paddy" && x.name !== "MTU 1001")) { const [a, b] = fieldDaysOf(v); for (const n of [v.name, ...v.aliases]) expect(Math.abs(longOf(n) - (a + b) / 2), n).toBeLessThanOrEqual(8); }
  });
  it("land in acres and cents", () => { const u = { acre: "{n} acre", acres: "{n} acres", cent: "{n} cent", cents: "{n} cents" }; expect([2.55, 1, 0.01, 0, 1.999].map((n) => landOf(u, n))).toEqual(["2 acres 55 cents", "1 acre", "1 cent", "0 cents", "2 acres"]); });
});

describe("what to plant", () => {
  const T = "2026-12-29";
  it("knows a crop by its whole name", () => { expect(["Red chilli", "Red gram", "Green chillies", "black gram LBG 752", "Bengal gram", "Rice", "Mokka jonna", "Sweet corn", "Oil palm", "Groundnut K-6", "Blackberry"].map(cropId)).toEqual(["chilli", "redgram", "chilli", "blackgram", "bengalgram", "paddy", null, "maize", "oilpalm", "groundnut", null]); });
  it("a field marked in Anantapur is judged by Anantapur's climate and its own soil and water", () => {
    const land = { id: "land-1", name: "x", ring: [], acres: 1, made: "", place: { village: null, mandal: null, district: "Anantapur" }, soil: { texture: "Clay", ph: null, clay: null, day: T }, about: { crop: null, variety: "", planted: "", water: "Rainfed" } };
    const f = factsOf({ ...FIELDS[0]!, id: "land-1", crop: null, stage: "fallow", irrigation: { en: "Rainfed" } }, null, T, groundOf(land));
    expect(f.facts).toMatchObject({ district: "Anantapur", zone: "scarce-rainfall", soil: "clay", water: "rainfed", waterSure: "none" }); expect(f.guessed).toContain("soil");
  });
  it("a crop the rules do not know is a fact to check, not an empty field", () => { expect(factsOf({ ...FIELDS[0]!, id: "x", crop: { en: "Banana" } }, null, T).guessed).toContain("state"); });
  it("a crop that loses money at the usual yield is not the best fit while another pays", () => {
    const facts = { ...factsOf({ ...FIELDS[0]!, id: "x", crop: null, stage: "fallow", irrigation: { en: "Borewell" } }, null, "2027-06-20").facts, soil: "loam" as const }, plans = plantPlans(facts, "2027-06-20");
    expect(plans.length).toBeGreaterThan(2); expect(plans[0]!.money!.marginA2flRs).toBeGreaterThan(0); for (const p of plans) if ((p.money?.marginA2flRs ?? 0) < 0) expect(p.cautions.some((c) => /does not cover/.test(c.text.en)), p.crop).toBe(true);
    expect(advise(facts, "2027-06-20").plant[0]!.crop).toBe(plans[0]!.crop);
  });
});
