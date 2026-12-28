"use client";
/** Where do I find it? Every page by what a farmer wants to do, and beside each name what that page says right now. */
import { BadgeCheck, BookOpen, Bell, Calculator, Camera, ChartNoAxesColumn, ClipboardCheck, CloudSun, FileText, FlaskConical, House, IndianRupee, Landmark, LandPlot, Leaf, LifeBuoy, ListChecks, Lock, Map as MapIcon, MessageCircle, Package, PenLine, PiggyBank, Scale, SearchX, Settings, ShieldCheck, Sprout, Store, TrendingUp, Users, WalletCards, type LucideIcon } from "lucide-react";
import Link from "@/inside/Link";
import { useState } from "react";
import { useFields } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import { perBag, useBooks, useHours, useLivePaddy } from "@/inside/desk/data";
import { useWork } from "@/inside/farm/data";
import { Button, ButtonLink, Empty, PageHead, Search, Tile, type Tint } from "@/inside/kit";
import { useShed } from "@/inside/supply/data";
import { tabOf, useSlips } from "@/inside/supply/slipdata";
import { useCash, useOwed } from "@/inside/trade/data";
import { useSchemeBoard } from "@/lib/data/schemes";
import { useI18n } from "@/lib/i18n";
import { fill, rupee } from "../words";
import { useUnread } from "./notices";
import s from "./more.module.css";

type Group = "land" | "grow" | "buy" | "sell" | "money" | "help" | "me";
const PAGES: { group: Group; tint: Tint; items: [string, string, LucideIcon][] }[] = [
  { group: "land", tint: "green", items: [["today", "/app/today", House], ["farm", "/app/farm", Sprout], ["fields", "/app/farm/fields", LandPlot], ["tasks", "/app/farm/tasks", ListChecks], ["weather", "/app/farm/weather", CloudSun], ["maps", "/app/maps", MapIcon], ["eye", "/app/eye", Camera]] },
  { group: "sell", tint: "blue", items: [["markets", "/app/markets", TrendingUp], ["harvest", "/app/markets/harvest", Store], ["supply", "/app/markets/supply", ChartNoAxesColumn]] },
  { group: "money", tint: "blue", items: [["money", "/app/money", IndianRupee], ["entry", "/app/money/entries/new", PenLine], ["ledger", "/app/money/ledger", BookOpen], ["cashflow", "/app/money/cashflow", WalletCards], ["outcomes", "/app/money/outcomes", PiggyBank]] },
  { group: "buy", tint: "amber", items: [["inputs", "/app/inputs", Package], ["check", "/app/inputs/check", ShieldCheck], ["documents", "/app/inputs/documents", FileText], ["quotes", "/app/inputs/quotes", Scale], ["groups", "/app/inputs/groups", Users], ["actions", "/app/actions", ClipboardCheck]] },
  { group: "grow", tint: "green", items: [["grow", "/app/farm/grow", Leaf], ["plans", "/app/farm/scenarios", Calculator], ["knowledge", "/app/knowledge", FlaskConical]] },
  { group: "help", tint: "plain", items: [["ask", "/app/ask", MessageCircle], ["schemes", "/app/schemes", Landmark], ["help", "/app/more/help", LifeBuoy]] },
  { group: "me", tint: "plain", items: [["notifications", "/app/more/notifications", Bell], ["settings", "/app/more/settings", Settings], ["data", "/app/more/data", Lock], ["sources", "/app/system", BadgeCheck]] },
];
const COUNT = PAGES.reduce((a, g) => a + g.items.length, 0);

/** What each page says now, in a word or two. A page with nothing to say stays quiet. */
function useSaying(): Record<string, string | undefined> {
  const { d } = useI18n(), t = d.inside.help.more.home.now;
  const now = useNow().getTime(), { open } = useWork(), fields = useFields(), { now: air } = useHours(), shed = useShed(), slips = useSlips(), owed = useOwed(), cash = useCash(), books = useBooks("ssn-kharif-2026"), paddy = useLivePaddy(), board = useSchemeBoard(), unread = useUnread();
  const late = open.filter((j) => j.when < now).length, short = shed.filter((x) => x.shortG > 0).length, wait = slips.filter((x) => tabOf(x.state) === "wait").length, fit = board.data!.results.filter((r) => r.outcome === "meets").length;
  const n = (text: string, v: number) => (v ? fill(text, { n: v }) : undefined);
  return {
    tasks: late ? fill(t.late, { n: late }) : n(t.jobs, open.length), fields: n(t.fields, fields.length), weather: air?.tempC != null ? fill(t.temp, { n: Math.round(air.tempC) }) : undefined, inputs: short ? fill(t.short, { n: short }) : t.nothing,
    money: fill(t.profit, { amount: rupee(books.now) }), cashflow: cash.unknown ? undefined : fill(t.cash, { amount: rupee(cash.inHand / 100) }), ledger: n(t.owed, owed.filter((o) => o.kind !== "help").length), markets: paddy.all[0] ? fill(t.price, { amount: rupee(perBag(paddy.all[0].now)) }) : undefined, schemes: n(t.fit, fit), actions: n(t.slips, wait), notifications: n(t.unread, unread),
  };
}

export function More() {
  const { d } = useI18n();
  const t = d.inside.help.more.home;
  const says = useSaying();
  const [q, setQ] = useState("");
  const w = q.trim().toLowerCase();
  const groups = PAGES.map((g) => ({ ...g, items: g.items.filter(([id]) => !w || `${t.pages[id]!.join(" ")} ${t.words[id] ?? ""}`.toLowerCase().includes(w)) })).filter((g) => g.items.length);
  return (
    <>
      <PageHead title={t.title} note={fill(t.note, { n: COUNT })}><div className={s.finder}><Search value={q} set={setQ} label={t.search} /></div></PageHead>
      {groups.length === 0 && <div className={s.card}><Empty icon={SearchX} title={t.none} note={t.noneNote}><span className={s.two}><Button onClick={() => setQ("")}>{t.show}</Button><ButtonLink look="main" icon={MessageCircle} href="/app/ask">{t.ask}</ButtonLink></span></Empty></div>}
      <div className={s.groups}>
        {groups.map((g) => (
          <section key={g.group} aria-labelledby={`g-${g.group}`} className={s.card}>
            <h2 id={`g-${g.group}`}>{t.groups[g.group]}</h2>
            <ul>{g.items.map(([id, href, I]) => <li key={id}><Link href={href}><Tile icon={I} tint={g.tint} /><span><strong>{t.pages[id]![0]}</strong><small>{t.pages[id]![1]}</small></span>{says[id] && <b>{says[id]}</b>}</Link></li>)}</ul>
          </section>
        ))}
      </div>
    </>
  );
}
