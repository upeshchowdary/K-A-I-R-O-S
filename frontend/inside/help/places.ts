import { BadgeCheck, BookOpen, Bell, Calculator, Camera, ChartNoAxesColumn, ClipboardCheck, CloudSun, FileText, FlaskConical, House, IndianRupee, Landmark, LandPlot, Leaf, LifeBuoy, ListChecks, Lock, Map as MapIcon, MessageCircle, Package, PenLine, PiggyBank, Scale, Settings, ShieldCheck, Sprout, Store, TrendingUp, Users, WalletCards, type LucideIcon } from "lucide-react";
import type { Tint } from "../desk/icons";

/** Every page of the farm, by what a farmer is after. More lists them; the search finds them (desk/Finder.tsx). Their words are in inside.help.more.home. */
export type Group = "land" | "grow" | "buy" | "sell" | "money" | "help" | "me";
export const PAGES: { group: Group; tint: Tint; items: [string, string, LucideIcon][] }[] = [
  { group: "land", tint: "green", items: [["today", "/app/today", House], ["farm", "/app/farm", Sprout], ["fields", "/app/farm/fields", LandPlot], ["tasks", "/app/farm/tasks", ListChecks], ["weather", "/app/farm/weather", CloudSun], ["maps", "/app/maps", MapIcon], ["eye", "/app/eye", Camera]] },
  { group: "sell", tint: "blue", items: [["markets", "/app/markets", TrendingUp], ["harvest", "/app/markets/harvest", Store], ["supply", "/app/markets/supply", ChartNoAxesColumn]] },
  { group: "money", tint: "blue", items: [["money", "/app/money", IndianRupee], ["entry", "/app/money/entries/new", PenLine], ["ledger", "/app/money/ledger", BookOpen], ["cashflow", "/app/money/cashflow", WalletCards], ["outcomes", "/app/money/outcomes", PiggyBank]] },
  { group: "buy", tint: "amber", items: [["inputs", "/app/inputs", Package], ["check", "/app/inputs/check", ShieldCheck], ["documents", "/app/inputs/documents", FileText], ["quotes", "/app/inputs/quotes", Scale], ["groups", "/app/inputs/groups", Users], ["actions", "/app/actions", ClipboardCheck]] },
  { group: "grow", tint: "green", items: [["grow", "/app/farm/grow", Leaf], ["plans", "/app/farm/scenarios", Calculator], ["knowledge", "/app/knowledge", FlaskConical]] },
  { group: "help", tint: "plain", items: [["ask", "/app/ask", MessageCircle], ["schemes", "/app/schemes", Landmark], ["help", "/app/more/help", LifeBuoy]] },
  { group: "me", tint: "plain", items: [["notifications", "/app/more/notifications", Bell], ["settings", "/app/more/settings", Settings], ["data", "/app/more/data", Lock], ["sources", "/app/system", BadgeCheck]] },
];
