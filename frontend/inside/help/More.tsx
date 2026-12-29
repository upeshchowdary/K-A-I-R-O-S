"use client";
/** Where do I find it? Every page by what a farmer wants to do, and beside each name what that page says right now. */
import { MessageCircle, SearchX } from "lucide-react";
import Link from "@/inside/Link";
import { useState } from "react";
import { useFields, useMoney } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import { perBag, SEASONS, useBooks, useHours, useLivePaddy, type SeasonId } from "@/inside/desk/data";
import { useWork } from "@/inside/farm/data";
import { Button, ButtonLink, Empty, PageHead, Search, Tile } from "@/inside/kit";
import { useOwnFarm } from "@/inside/land/own";
import { useShed } from "@/inside/supply/data";
import { tabOf, useSlips } from "@/inside/supply/slipdata";
import { useCash, useOwed } from "@/inside/trade/data";
import { useSchemeBoard } from "@/lib/data/schemes";
import { useI18n } from "@/lib/i18n";
import { useHydrated } from "@/lib/store";
import { fill, rupee } from "../words";
import { useUnread } from "./notices";
import { PAGES } from "./places";
import s from "./more.module.css";

const COUNT = PAGES.reduce((a, g) => a + g.items.length, 0);

/** What each page says now, in a word or two. A page with nothing to say stays quiet. */
function useSaying(): Record<string, string | undefined> {
  const { d } = useI18n(), t = d.inside.help.more.home.now;
  const now = useNow().getTime(), { open } = useWork(), fields = useFields(), { now: air } = useHours(), shed = useShed(), slips = useSlips(), owed = useOwed(), cash = useCash(), own = useOwnFarm(), money = useMoney(), books = useBooks(own ? money.filter((e) => e.basis === "actual" && SEASONS.some((x) => x.id === e.seasonId)).sort((a, b) => b.date.localeCompare(a.date))[0]?.seasonId as SeasonId ?? "ssn-kharif-2026" : "ssn-kharif-2026"), paddy = useLivePaddy(), board = useSchemeBoard(), unread = useUnread();
  const late = open.filter((j) => j.when < now).length, short = shed.filter((x) => x.shortG > 0).length, wait = slips.filter((x) => tabOf(x.state) === "wait").length, fit = board.data!.results.filter((r) => r.outcome === "meets").length;
  const n = (text: string, v: number) => (v ? fill(text, { n: v }) : undefined);
  return {
    tasks: late ? fill(t.late, { n: late }) : n(t.jobs, open.length), fields: n(t.fields, fields.length), weather: air?.tempC != null ? fill(t.temp, { n: Math.round(air.tempC) }) : undefined, inputs: short ? fill(t.short, { n: short }) : shed.length ? t.nothing : undefined,
    money: books.bills.all ? fill(t.profit, { amount: rupee(books.now) }) : undefined, cashflow: cash.unknown ? undefined : fill(t.cash, { amount: rupee(cash.inHand / 100) }), ledger: n(t.owed, owed.filter((o) => o.kind !== "help").length), markets: paddy.all[0] ? fill(t.price, { amount: rupee(perBag(paddy.all[0].now)) }) : undefined, schemes: n(t.fit, fit), actions: n(t.slips, wait), notifications: n(t.unread, unread),
  };
}

export function More() {
  const { d } = useI18n();
  const t = d.inside.help.more.home;
  const said = useSaying(), says = useHydrated() ? said : {}; // what the sample farm would say is not sent along to somebody with their own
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
