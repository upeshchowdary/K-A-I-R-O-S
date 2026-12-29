"use client";
/** When does the crop crowd the mandis? One usual year as a hundred sacks, piled in the month they came. It says how often that was right, and what nobody can tell. Crowded never means that prices will fall. */
import { ArrowRight, CircleHelp, PackageX, TrendingUp } from "lucide-react";
import Link from "@/inside/Link";
import { useRouter } from "next/navigation";
import { useState, type CSSProperties } from "react";
import { usePageControl } from "@/lib/assistant/store";
import { harvestMonths, supplyChoices, supplyData, useSupplyOutlook } from "@/lib/data/supply";
import { useI18n } from "@/lib/i18n";
import { supplyCrop, supplyDistrict } from "@/lib/supply/crops";
import { harvestMonth, seasonOrder } from "@/lib/supply/outlook";
import type { OptionId, SupplyAnswer, SupplyCropId } from "@/lib/supply/types";
import { ButtonLink, desk, Empty, kit, PageHead, Panel, Tabs } from "../kit";
import { useMarked, useOwnFarm } from "../land/own";
import { fill } from "../words";
import { Nav } from "./Nav";
import { Pick } from "./Prices";
import { countLines } from "./sums";
import s from "./supply.module.css";
import p2 from "./prices.module.css";

const HREF: Partial<Record<OptionId, string>> = { compare: "/app/markets/harvest", support: "/app/schemes/paddy-msp", spread: "/app/farm/grow" };

export function Supply() {
  const { d } = useI18n();
  const t = d.inside.trade.arrive, own = d.supply;
  const months = harvestMonths(), router = useRouter();
  const [crop, setCrop] = useState<SupplyCropId>("paddy");
  const [asked, setPlace] = useState<string | null | undefined>(undefined), mine = useOwnFarm(), lands = useMarked();
  // until somebody chooses: where the farm lies, and on an own farm nothing at all while no field has said
  const place = asked !== undefined ? asked : mine ? lands.map((l) => supplyDistrict(l.place?.district)).find((x) => x) ?? null : "Guntur";
  const [when, setWhen] = useState(months[0]!.value);
  const [tab, setTab] = useState<"why" | "right" | "now">("why");
  usePageControl("supply", (p) => {
    const c = supplyCrop(p.crop), m = harvestMonth(p.harvestMonth);
    if (c) setCrop(c);
    if (p.district === "all") setPlace(null); else if (supplyDistrict(p.district)) setPlace(supplyDistrict(p.district));
    if (m !== null) setWhen(months.find((x) => x.month === m)!.value);
    if (p.view === "reports") router.push("/app/markets");
  });
  const month = (months.find((x) => x.value === when) ?? months[0]!).month;
  const { data } = useSupplyOutlook(crop, place, month);
  if (!data) return <PageHead title={t.page} note={own.empty} />;
  const { answer: a, words: w } = data;
  const behind = { why: [...w.where.slice(1), ...w.why], right: w.right.length ? w.right : [own.right.noMonths], now: w.now };
  return (
    <>
      <Nav of="markets" />
      <div className={p2.lead}><PageHead title={w.lead} note={w.where[0] ?? w.price}><ButtonLink icon={TrendingUp} href="/app/markets">{t.reports}</ButtonLink></PageHead></div>
      <div className={s.picks}>
        <Pick label={t.crop} value={crop} set={(x) => setCrop(x as SupplyCropId)}>{supplyChoices.crops.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Pick>
        <Pick label={t.month} value={when} set={setWhen}>{months.map((m) => <option key={m.value} value={m.value}>{own.months[m.month]} {m.year}</option>)}</Pick>
        <Pick label={t.place} value={place ?? ""} set={(x) => setPlace(x || null)}><option value="">{t.anywhere}</option>{supplyChoices.districts.map((x) => <option key={x}>{x}</option>)}</Pick>
      </div>
      <div className={kit.grid}>
        <Year a={a} pick={(m) => setWhen(months.find((x) => x.month === m)!.value)} />
        <div className={`${desk.w7} ${kit.stack}`}>
          <Panel id="behind" title={t.behind} tools={<Tabs name={t.behind} on={tab} set={setTab} items={(["why", "right", "now"] as const).map((id) => ({ id, label: t.tabs[id] }))} />}>
            <ul className={s.lines}>{behind[tab].map((x) => <li key={x}>{x}</li>)}{w.where[0] && tab === "why" && <li>{w.price}</li>}</ul>
            {tab === "now" && a.area && <p className={desk.src}>{t.source}: <a className={s.link} href={supplyData.signs.area.url} target="_blank" rel="noreferrer">{supplyData.signs.area.source}</a></p>}
          </Panel>
          <Panel id="unknown" title={t.unknown}><ul className={s.unknown}>{[...w.unknown, t.week].map((x) => <li key={x}><CircleHelp size={18} strokeWidth={1.9} aria-hidden="true" /><p>{x}</p></li>)}</ul></Panel>
        </div>
        <Panel id="act" title={t.act} className={desk.w5}><ul className={s.acts}>{a.options.map((o) => { const x = own.options[o] as { t: string; b: string; link?: string }; return <li key={o}><strong>{x.t}</strong><p>{x.b}</p>{x.link && HREF[o] && <Link href={HREF[o]}>{x.link}<ArrowRight size={16} aria-hidden="true" /></Link>}</li>; })}</ul></Panel>
      </div>
      <p className={p2.source}>{w.source} {own.method}</p>
    </>
  );
}

const signed = (x: number) => { const p = Math.round((x - 1) * 100); return `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p)}%`; };

/** Twelve piles of sacks, and under each the price of that month against the months around it. */
function Year({ a, pick }: { a: SupplyAnswer; pick: (m: number) => void }) {
  const { d } = useI18n();
  const t = d.inside.trade.arrive, own = d.supply, c = own.chart, r = a.record;
  const [over, setOver] = useState<number | null>(null);
  if (!r || (!r.share && !r.priceByMonth.some(Boolean))) return <Panel id="year" title={t.title} className={desk.w12}><Empty icon={PackageX} title={t.none} note={t.noneNote} /></Panel>;
  const order = seasonOrder(r), rush = r.rush ?? [], share = r.share;
  const sacks = share ? countLines(order.map((m) => ({ id: String(m), value: share[m]! })), 1 / 100) : order.map(() => 0);
  const priced = r.priceByMonth.some(Boolean), reach = Math.max(0.05, ...r.priceByMonth.flatMap((p) => (p ? [Math.abs(p.low - 1), Math.abs(p.high - 1)] : [])));
  const at = (v: number) => 50 - ((v - 1) / reach) * 46;
  const m = over ?? a.month, k = order.indexOf(m), p = r.priceByMonth[m], by = p ? Math.round((p.mid - 1) * 100) : 0;
  const single = Object.values(r.shareByYear).map((x) => Math.round(x[m]! * 100));
  const table = { head: [c.month, c.share, c.change, c.range], rows: order.map((x, i) => { const q = r.priceByMonth[x]; return [own.months[x]!, share ? `${sacks[i]}%` /* the same count as the piles: rounded one by one they add up to 101 */ : c.noPrice, q ? signed(q.mid) : c.noPrice, q ? `${signed(q.low)} to ${signed(q.high)}` : c.noPrice]; }) };
  const names = r.mandis.slice(0, 3).map((x) => x.name), whose = !names.length ? null : fill(r.mandis.length > 3 ? t.whoseMore : t.whose, { names: names.length < 2 ? names[0]! : r.mandis.length > 3 ? names.join(", ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`, n: r.mandis.length - 3 });
  return (
    <Panel id="year" title={share ? t.title : t.price} note={!share ? t.noneNote : rush.length ? t.note : t.noteNo} className={desk.w12} table={table}>
      <div className={s.year} onPointerLeave={() => setOver(null)}>
        {order.map((x, i) => { const q = r.priceByMonth[x]; return (
          <button key={x} type="button" aria-pressed={x === a.month} data-rush={rush.includes(x) || undefined} onPointerEnter={(e) => e.pointerType === "mouse" && setOver(x)} onFocus={() => setOver(x)} onBlur={() => setOver(null)} onClick={() => pick(x)} style={{ "--m": i } as CSSProperties}>
            <span className="sr">{share ? fill(t.sacks, { month: own.months[x]!, n: sacks[i]! }) : own.months[x]}{q && `, ${t.price}: ${signed(q.mid)}`}</span>
            {share && <span className={s.pile}>{Array.from({ length: sacks[i]! }, (_, j) => <i key={j} style={{ "--j": j } as CSSProperties} />)}</span>}
            {share && <b aria-hidden="true">{sacks[i]}</b>}
            <small aria-hidden="true">{own.months[x]!.slice(0, 3)}</small>
            {priced && <span className={s.price}>{q && <><u style={{ top: `${at(q.high)}%`, bottom: `${100 - at(q.low)}%` }} /><em style={{ top: `${at(q.mid)}%` }} /></>}</span>}
          </button>); })}
      </div>
      {priced && <p className={s.axis}>{share && <strong>{t.price}</strong>}<span>{t.priceKey}</span></p>}
      <p className={s.read} aria-live="polite"><strong>{share ? fill(t.sacks, { month: own.months[m]!, n: sacks[k]! }) : own.months[m]}.</strong> {share && single.length > 1 && fill(t.years, { a: Math.min(...single), b: Math.max(...single) })} {p ? fill(by > 0 ? c.readUp : by < 0 ? c.readDown : c.readSame, { n: Math.abs(by) }) : fill(t.noPrice, { month: own.months[m]! })}</p>
      {share && whose && <p className={desk.src}>{whose}</p>}
      {share && <ul className={desk.legend}>{rush.length > 0 && <li><i data-kind="box" style={{ "--tone": "#17794c" } as CSSProperties} />{t.rush}</li>}<li><i data-kind="box" style={{ "--tone": "#a9cdbb" } as CSSProperties} />{t.other}</li><li><i data-kind="box" style={{ "--tone": "#f0c55c" } as CSSProperties} />{t.you}</li><li className={desk.unit}>{t.sack}</li></ul>}
    </Panel>
  );
}
