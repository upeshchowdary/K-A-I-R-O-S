"use client";
/** What changed and needs a look, made from the farm's own state: jobs, dues, bills, stock, slips, rain. The mandi price is added on the page itself. */
import { ClipboardCheck, CloudRain, IndianRupee, Package, ReceiptText, Sprout, type LucideIcon } from "lucide-react";
import { useMemo } from "react";
import { useWeather } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import type { Tint } from "@/inside/kit";
import { useI18n } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { support, useDaysAhead, useLivePaddy, perBag } from "../desk/data";
import { useWork } from "../farm/data";
import { useShed } from "../supply/data";
import { weight } from "../supply/say";
import { tabOf, useSlips } from "../supply/slipdata";
import { useBook, useOwed } from "../trade/data";
import { useTrade } from "../trade/store";
import { isCut, titleOf } from "../trade/sums";
import { clock, dayIst, dayTag, dayWord, fill, istMs, rupee, shortDay } from "../words";

export type Part = "now" | "week" | "know";
export interface Notice { /** changes when the matter changes, so a changed notice is new again */ id: string; part: Part; icon: LucideIcon; tint: Tint; title: string; note: string; href: string; tag: string; live?: boolean }

const DAY = 86_400_000;
const R = (paise: number) => rupee(Math.round(paise / 100));

export function useNotices(): Notice[] {
  const { d } = useI18n(), t = d.inside.help.more.news, jobs = d.inside.jobs;
  const now = useNow().getTime();
  const { open } = useWork(), owed = useOwed(), book = useBook(), shed = useShed(), slips = useSlips(), { days } = useDaysAhead(), at = useWeather().from.at;
  return useMemo(() => {
    const part = (when: number): Part => (dayIst(when) <= dayIst(now) ? "now" : when - now < 7 * DAY ? "week" : "know");
    const out: (Notice & { when: number })[] = [];
    for (const j of open) {
      if (j.when - now > 7 * DAY) continue;
      const w = jobs[j.id], late = j.when < now, title = w?.title ?? j.job.title.en;
      out.push({ id: `job-${j.id}-${dayIst(j.when)}${late ? "-late" : ""}`, when: j.when, part: late ? "now" : part(j.when), icon: Sprout, tint: late ? "red" : "green", title: late ? fill(t.late, { job: title }) : title, note: fill(t.job, { day: dayWord(j.when, now), time: clock(j.when), why: w?.note ?? j.job.reason.en }), href: "/app/farm/tasks", tag: dayTag(j.when, now) });
    }
    for (const o of owed) {
      if (o.kind === "help" || o.days > 14) continue;
      const late = o.days < 0, v = { amount: R(o.paise), what: o.what };
      out.push({ id: `due-${o.id}-${o.day}${late ? "-late" : ""}`, when: istMs(o.day, 9), part: late ? "now" : part(istMs(o.day, 9)), icon: IndianRupee, tint: late ? "red" : o.out ? "amber" : "blue", title: fill(late ? (o.out ? t.payLate : t.getLate) : o.out ? t.pay : t.get, v), note: late ? fill(t.ago, { day: shortDay(o.day) }) : o.days === 0 ? t.today : o.days === 1 ? t.tomorrow : fill(t.by, { day: shortDay(o.day), n: o.days }), href: "/app/money/cashflow", tag: dayTag(istMs(o.day, 9), now) });
    }
    for (const x of slips) {
      if (tabOf(x.state) !== "wait") continue;
      const when = x.until ? istMs(x.until.slice(0, 10), 20) : now + 2 * DAY, v = { amount: R(x.total), to: x.to, day: x.until ? shortDay(x.until) : "" };
      out.push({ id: `slip-${x.id}-${x.state}`, when, part: part(when), icon: ClipboardCheck, tint: "amber", title: fill(t.slip, { what: x.title }), note: fill(x.until && !x.late ? t.slipBy : t.slipNote, v), href: `/app/actions/${x.id}`, tag: x.until ? dayTag(when, now) : "" });
    }
    const wet = days.find((x) => x.wet && x.wet !== "drops") ?? days.find((x) => x.wet && x.day <= dayIst(now + 2 * DAY));
    if (wet?.wet) { const when = istMs(wet.day, 6); out.push({ id: `rain-${wet.day}-${wet.wet}`, when, part: part(when), icon: CloudRain, tint: "blue", title: fill(t.rain[wet.wet], { day: shortDay(wet.day), mm: Math.round(wet.mm) }), note: fill(t.rainNote[wet.wet], { time: at ? clock(Date.parse(at)) : "" }), href: "/app/farm/weather", tag: dayTag(when, now), live: true }); }
    const bare = book.filter((e) => e.status === "posted" && e.basis === "actual" && (e.kind === "sale" || e.kind === "expense") && e.proof !== "verified-receipt" && !isCut(e.id)).sort((a, b) => b.amount - a.amount);
    if (bare[0]) out.push({ id: `bills-${bare.length}-${bare[0].id}`, when: now + 3 * DAY, part: "week", icon: ReceiptText, tint: "amber", title: bare.length === 1 ? t.billOne : fill(t.bills, { n: bare.length }), note: fill(t.billsNote, { what: titleOf(bare[0]), amount: R(bare[0].amount) }), href: "/app/money/ledger?show=nobill", tag: "" });
    for (const x of shed) if (x.shortG > 0) out.push({ id: `stock-${x.id}-${x.shortG}`, when: now + 4 * DAY, part: "week", icon: Package, tint: "amber", title: fill(t.stock, { name: x.name, n: weight(x.shortG, x.wet) }), note: fill(t.stockNote, { have: weight(x.haveG + x.comingG, x.wet), need: weight(x.needG, x.wet) }), href: "/app/inputs", tag: "" });
    return out.sort((a, b) => a.when - b.when);
  }, [open, owed, book, shed, slips, days, at, now, t, jobs]);
}

/** Today's best paddy price in the mandis round the farm, against the government's. */
export function usePriceNotice(): { notice: Notice | null; status: string; reload: () => void } {
  const { d } = useI18n(), t = d.inside.help.more.news;
  const { all, status, reload } = useLivePaddy(), unit = useTrade((s) => s.unit), now = useNow().getTime();
  return useMemo(() => {
    const best = all[0];
    if (!best) return { notice: null, status, reload };
    const each = (q: number) => Math.round(unit === "bag" ? perBag(q) : q), per = unit === "bag" ? t.perBag : t.perQ, by = each(best.now) - each(support.price);
    return { status, reload, notice: { id: `price-${best.day}-${best.id}`, part: "know", icon: IndianRupee, tint: "blue", title: fill(t.price, { place: best.name, amount: rupee(each(best.now)), unit: per }), note: `${by === 0 ? t.same : fill(by > 0 ? t.above : t.below, { by: rupee(Math.abs(by)) })} ${fill(t.report, { day: shortDay(best.day) })}`, href: `/app/markets/${best.id}`, tag: dayTag(istMs(best.day, 9), now), live: true } };
  }, [all, status, reload, unit, now, t]);
}

/** How many matters of the farm have not been read yet: for the bell in the frame. */
export function useUnread(): number {
  const read = useDemo((s) => s.readNotifications), all = useNotices();
  return all.filter((x) => x.part !== "know" && !read.includes(x.id)).length;
}
