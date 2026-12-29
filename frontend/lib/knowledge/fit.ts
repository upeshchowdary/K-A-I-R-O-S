/** How far a card can be trusted on this farm, and which cards matter there today. */
import { PRACTICES } from "./library";
import { rung } from "./ladder";
import type { SeasonNow } from "./season";
import type { Practice } from "./types";

export type FitLevel = "sure" | "likely" | "try-small" | "not-grown" | "claim";
export interface Fit { level: FitLevel; /** the farm's crop the card is about */ crop: SeasonNow["crop"]; /** the crop is at this card's stage today */ now: boolean }

const general = (p: Practice) => p.crops.includes("all");

export function fitFor(p: Practice, fields: SeasonNow[]): Fit {
  const mine = fields.filter((f) => f.crop && p.crops.includes(f.crop));
  const now = (mine.length ? mine : general(p) ? fields : []).some((f) => f.stages.some((s) => p.stages.includes(s)) || p.stages.includes("anytime"));
  const crop = mine[0]?.crop ?? null;
  if (p.verdict === "weak") return { level: "claim", crop, now };
  if (!mine.length && !general(p)) return { level: "not-grown", crop: null, now: false };
  // tested in Andhra Pradesh with a comparison: sure. Tested in similar places: likely. The rest: try a strip first.
  const strong = rung(p.strength) >= 3;
  if (p.tested.in === "ap" && strong && p.verdict === "works") return { level: "sure", crop, now };
  if (p.tested.in !== "elsewhere" && strong) return { level: "likely", crop, now };
  return { level: "try-small", crop, now };
}

/** cards for the farm's crops at the stage they are in today: own crop before general, then the stronger proof */
export function usefulNow(fields: SeasonNow[], limit = 4): Practice[] {
  const value = (p: Practice) => {
    const own = fields.some((f) => f.crop && p.crops.includes(f.crop) && f.stages.some((s) => p.stages.includes(s)));
    const first = fields.some((f) => f.crop && p.crops[0] === f.crop && f.stages[0] !== undefined && p.stages.includes(f.stages[0]));
    const any = general(p) && fields.some((f) => f.stages.some((s) => p.stages.includes(s)));
    return own || any ? (own ? 10 : 3) + (first ? 4 : 0) + rung(p.strength) + (p.tested.in === "ap" ? 1 : 0) : 0;
  };
  // a claim that does not hold is worth reading, but it is not something to do today
  return PRACTICES.filter((p) => p.verdict !== "weak").map((p) => ({ p, v: value(p) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, limit).map((x) => x.p);
}
