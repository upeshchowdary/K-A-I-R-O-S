/**
 * Seen live: "Groundwater data is now displayed on the map". The map draws photo, crops, water and roads only, whatever the
 * model says. A sentence that claims more is replaced by the truth, with the nearest readings when there are any.
 */
const NOT_DRAWN = /\b(groundwater|water[- ]table|soil|air quality|air pollution|rainfall|radar|buildings?)\b/i;
const CLAIM = /\b(?:display(?:ed|ing|s)?|show(?:n|ing|s)?|visible|turned on|switched on|enabled|added|active|see)\b/i, DENIED = /\b(?:cannot|can't|can not|not|no|doesn't|isn't|unable)\b/i;

export function honestMap(reply: string, results: string[]): string {
  let told = false;
  const out = reply.split(/((?<=[.!?])\s+|\n)/).map((part) => {
    const what = NOT_DRAWN.exec(part)?.[1];
    if (!what || !/\b(?:map|layer)\b/i.test(part) || !CLAIM.test(part) || DENIED.test(part)) return part;
    if (told) return "";
    told = true;
    return `The map does not draw ${/water/i.test(what) ? "groundwater" : what.toLowerCase()}.${/water/i.test(what) ? wells(results) : ""}`;
  }).join("");
  return out.trim();
}

function wells(results: string[]): string {
  for (const text of results) {
    let r: { dataReport?: { groundwater?: { nearestStations?: { name?: string; latestDepthMBgl?: number | null; date?: string | null }[] } } };
    try { r = JSON.parse(text); } catch { continue; }
    const near = (r?.dataReport?.groundwater?.nearestStations ?? []).filter((x) => x.name && typeof x.latestDepthMBgl === "number").slice(0, 3);
    if (near.length) return ` The nearest measured wells: ${near.map((x) => `${x.name}, ${x.latestDepthMBgl} m below the ground${x.date ? ` (${x.date})` : ""}`).join("; ")}.`;
  }
  return "";
}
