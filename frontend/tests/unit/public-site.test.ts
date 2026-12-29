/** The site stands on the open internet: its allowance is not for other sites, and a refused server is not the end of the weather. */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as tile } from "@/app/api/maps/ee/tiles/[layer]/[z]/[x]/[y]/route";
import { POST as stats } from "@/app/api/maps/satellite/stats/route";
import { getWeather } from "@/lib/api/client";
import { privacy } from "@/lib/i18n/privacy";
import { refused } from "@/lib/server-guard";
import { liveWeatherSchema } from "@/lib/weather";

vi.mock("@/lib/maps/server/earthengine", () => ({ EE_LAYERS: new Set(["ndvi"]), EE_DATED_LAYERS: new Set(["ndvi"]), fetchEeTile: async () => ({ status: 200, body: Buffer.from("x"), contentType: "image/png" }) }));
afterEach(() => vi.unstubAllGlobals());
const from = (headers: Record<string, string>) => new Request("https://site.test/api/x", { method: "POST", headers });

describe("routes that spend an allowance", () => {
  it("answer this site's pages and refuse other sites", () => {
    expect(refused(from({ "sec-fetch-site": "same-origin" }), "a", 1)).toBeNull();
    expect(refused(from({ "sec-fetch-site": "cross-site" }), "a", 9)?.status).toBe(403);
    expect(refused(from({ "sec-fetch-site": "same-site" }), "a", 9)?.status).toBe(403);
  });
  it("count one visitor's requests, and let them through again later", () => {
    const one = from({ "x-forwarded-for": "10.0.0.1, 10.9.9.9" });
    expect(refused(one, "b", 2, 60_000, 0)).toBeNull(); expect(refused(one, "b", 2, 60_000, 1000)).toBeNull();
    const no = refused(one, "b", 2, 60_000, 2000)!; expect(no.status).toBe(429); expect(no.headers.get("retry-after")).toBe("58");
    expect(refused(from({ "x-forwarded-for": "10.0.0.2" }), "b", 2, 60_000, 2000)).toBeNull(); expect(refused(one, "b", 2, 60_000, 61_000)).toBeNull();
  });
});

describe("crop pictures", () => {
  const ask = (z: number, x: number, y: number, date: string) => tile(new Request(`https://site.test/t?date=${date}`), { params: Promise.resolve({ layer: "ndvi", z: String(z), x: String(x), y: String(y) }) });
  const day = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
  it("are drawn for Andhra Pradesh and may be kept by the network", async () => { const r = await ask(12, 2965, 1859, day); expect(r.status).toBe(200); expect(r.headers.get("cache-control")).toContain("s-maxage"); });
  it("are not drawn for the rest of the world, for a far future or for long ago", async () => { const far = await ask(12, 1200, 1500, day); expect(far.status).toBe(200); expect((await far.arrayBuffer()).byteLength).toBeGreaterThan(60); expect((await ask(12, 2965, 1859, "2020-01-01")).status).toBe(400); expect((await ask(12, 2965, 1859, "2099-01-01")).status).toBe(400); });
});

describe("the greenness of a field", () => {
  const ask = (lon: number, lat: number) => stats(new Request("https://site.test/s", { method: "POST", body: JSON.stringify({ ring: [[lon, lat], [lon + 0.002, lat], [lon + 0.002, lat + 0.002], [lon, lat + 0.002]] }) }));
  it("is read in the south of India only", async () => { for (const [lon, lat] of [[-80, 16], [77.2, 28.6], [100, 14]] as const) expect((await ask(lon, lat)).status).toBe(422); });
});

describe("weather when the server is refused", () => {
  const list = (n: number, v: number) => Array.from({ length: n }, () => v), t = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.now() + 19_800_000 + i * 3_600_000).toISOString().slice(0, 16));
  const main = { latitude: 16.5, longitude: 80.6, elevation: 20, current: { time: t(1)[0], temperature_2m: 29, relative_humidity_2m: 50, precipitation: 0, wind_speed_10m: 9, wind_gusts_10m: 12, cloud_cover: 5 }, hourly: { time: t(60), temperature_2m: list(60, 25), precipitation: list(60, 0), precipitation_probability: list(60, 3), wind_speed_10m: list(60, 8), cloud_cover: list(60, 10) }, daily: { time: ["2026-12-25"], temperature_2m_max: [29], temperature_2m_min: [19], precipitation_sum: [0], precipitation_probability_max: [2], wind_speed_10m_max: [11] } };
  it("the visitor's browser asks the same question, and warnings stay the server's", async () => {
    const side = { models: [], modelsOk: false, alerts: [], alertsOk: true, station: null }, asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => { asked.push(url); return url.startsWith("/api/weather") ? Response.json({ error: "x", side }, { status: 502 }) : url.includes("models=") ? new Response("no", { status: 429 }) : Response.json(main); });
    const w = liveWeatherSchema.parse(JSON.parse(await getWeather(16.5061, 80.6482)));
    expect(w.current.tempC).toBe(29); expect(w.alertsOk).toBe(true); expect(w.modelsOk).toBe(false); expect(asked[1]).toContain("latitude=16.51&longitude=80.65");
  });
  it("and says so when that fails too", async () => { vi.stubGlobal("fetch", async (url: string) => (url.startsWith("/api") ? Response.json({}, { status: 502 }) : new Response("no", { status: 429 }))); await expect(getWeather(16.5, 80.6)).rejects.toThrow(); });
});

describe("what the site tells about privacy", () => {
  it("has a page that is linked from the foot of every public page and from both forms", () => {
    const read = (p: string) => fs.readFileSync(path.resolve(__dirname, "../..", p), "utf8");
    expect(fs.existsSync(path.resolve(__dirname, "../../app/(grain)/(site)/privacy/page.tsx"))).toBe(true); expect(read("grain/Foot.tsx")).toContain('"/privacy"'); expect(read("account/Forms.tsx").match(/<Privacy \/>/g)).toHaveLength(2);
  });
  it("names every outside service the code speaks to", () => {
    const words = JSON.stringify(privacy); for (const x of ["Groq", "Sarvam", "Gemini", "OpenRouter", "Earth Engine", "Copernicus", "OpenStreetMap", "Photon", "SoilGrids", "Open-Meteo", "Esri", "OpenFreeMap", "Mapterhorn", "Amazon", "Vercel", "Neon"]) expect(words, x).toContain(x);
  });
});
