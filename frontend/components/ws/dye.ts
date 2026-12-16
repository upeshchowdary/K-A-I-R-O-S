import { matchRoute } from "@/lib/route-map";

/** Each workspace section is dyed one colour (see styles/dye.css). Kept as data so header, page and flood agree. */
export type Dye = "indigo" | "blue" | "paddy" | "lagoon" | "madder" | "brick" | "plum";

const BY_GROUP: Record<string, Dye> = {
  today: "indigo", farm: "paddy", maps: "lagoon", markets: "madder", money: "plum", inputs: "brick", ask: "blue", more: "plum",
};
const BY_ROUTE: Record<string, Dye> = { knowledge: "paddy", knowledgeDetail: "paddy", actions: "indigo", actionDetail: "indigo", system: "indigo" };

export const dyeForGroup = (group: string): Dye => BY_GROUP[group] ?? "indigo";
export function dyeForPath(pathname: string): Dye {
  const m = matchRoute(pathname);
  if (!m) return "indigo";
  return BY_ROUTE[m.def.id] ?? dyeForGroup(m.def.group);
}
/** ground, raised, well: mirrors --g0/--g1/--g2 for the canvas layers that cannot read a colour before it is applied */
export const DYE_RGB: Record<Dye, [string, string, string]> = {
  indigo: ["#1c2569", "#283383", "#131a4e"],
  blue: ["#1f3a86", "#2a489d", "#152a66"],
  paddy: ["#0d4d3b", "#14604a", "#08372a"],
  lagoon: ["#0b4650", "#125964", "#06323a"],
  madder: ["#7f1d37", "#962b47", "#5f1227"],
  brick: ["#86321c", "#923a22", "#652210"],
  plum: ["#47204f", "#5b2d64", "#331438"],
};
