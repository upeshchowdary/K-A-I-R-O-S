import type { IconName } from "./icons";
/** Every inside page, its words, its icon, and where "back" leads. Addresses are the same as before, so the assistant and the voice call keep working. */
export interface Place { href: string; name: string; icon: IconName; says: string }
export const PLACES = {
  today: { href: "/app/today", name: "Today", icon: "today", says: "What to do now, and why" }, farm: { href: "/app/farm", name: "My farm", icon: "farm", says: "Fields, seasons, jobs, weather" }, maps: { href: "/app/maps", name: "Maps", icon: "maps", says: "Your land from above" }, eye: { href: "/app/eye", name: "Eye", icon: "eye", says: "Photograph a leaf or a pack" }, plans: { href: "/app/farm/scenarios", name: "Compare plans", icon: "plans", says: "Which way of farming is safer" },
  markets: { href: "/app/markets", name: "Markets", icon: "markets", says: "Today's mandi prices" }, money: { href: "/app/money", name: "Money", icon: "money", says: "Profit, bills and what is owed" }, inputs: { href: "/app/inputs", name: "Inputs", icon: "inputs", says: "Stock, checks, quotes, groups" }, actions: { href: "/app/actions", name: "Actions", icon: "actions", says: "Waiting for your yes" },
  ask: { href: "/app/ask", name: "Ask KAIROS", icon: "ask", says: "Type, talk or call" }, schemes: { href: "/app/schemes", name: "Schemes", icon: "schemes", says: "Government help you may get" }, knowledge: { href: "/app/knowledge", name: "Knowledge", icon: "knowledge", says: "What works, and the proof" },
  notifications: { href: "/app/more/notifications", name: "Notifications", icon: "bell", says: "What changed" }, settings: { href: "/app/more/settings", name: "Settings", icon: "settings", says: "Text size, units, farm" }, data: { href: "/app/more/data", name: "My data", icon: "data", says: "What you share, and until when" }, help: { href: "/app/more/help", name: "Help", icon: "help", says: "How it works, emergencies" },
} as const satisfies Record<string, Place>;
export type PlaceId = keyof typeof PLACES;
export const RAIL: PlaceId[][] = [["today"], ["farm", "maps", "eye", "plans"], ["markets", "money", "inputs", "actions"], ["schemes", "knowledge"]];
export const RAIL_FOOT: PlaceId[] = ["notifications", "settings", "data", "help"];
/** The computer's dock: seven places. Everything else is one press away, under All. */
export const DOCK: { id: PlaceId; name: string }[] = [{ id: "today", name: "Today" }, { id: "farm", name: "Farm" }, { id: "maps", name: "Maps" }, { id: "eye", name: "Eye" }, { id: "markets", name: "Markets" }, { id: "money", name: "Money" }, { id: "inputs", name: "Inputs" }];
/** Five words at the thumb. Ask sits above them on every page. */
export const TABS: { id: PlaceId; name: string }[] = [{ id: "today", name: "Today" }, { id: "farm", name: "Farm" }, { id: "eye", name: "Eye" }, { id: "markets", name: "Market" }, { id: "money", name: "Money" }];
const under = (path: string, href: string) => path === href || path.startsWith(href + "/");
/** Which place a path belongs to: the longest address wins, so Compare plans is not My farm. */
export function placeOf(path: string): PlaceId { return (Object.keys(PLACES) as PlaceId[]).filter((k) => under(path, PLACES[k].href)).sort((a, b) => PLACES[b].href.length - PLACES[a].href.length)[0] ?? (path.startsWith("/app/farm") ? "farm" : "today"); }
export function tabOf(path: string): PlaceId | null { const p = placeOf(path); return TABS.some((t) => t.id === p) ? p : p === "maps" || p === "plans" ? "farm" : p === "inputs" ? "money" : null; }
/** The step up from a page, or null on the first page of a place. */
export function upFrom(path: string): Place | null { const p = PLACES[placeOf(path)]; return path === p.href ? null : p; }
