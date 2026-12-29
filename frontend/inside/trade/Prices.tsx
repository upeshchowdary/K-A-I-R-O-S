"use client";
/** What is my paddy fetching today, and where? The government's mandi report as a field of stalks, one mandi in the hand, and every price in a list. */
import { ArrowRight, CalendarX, CloudOff, RefreshCw, Scale, SearchX, SlidersHorizontal, Star, Store } from "lucide-react";
import Link from "@/inside/Link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useDemo } from "@/grain/app/data";
import { usePageControl } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";
import { apDistrictNames, canonicalDistrict, marketDay } from "@/lib/market-report";
import { voiceCrop } from "@/lib/voice/market";
import { useYardPrices } from "../board/data";
import { perBag, support, useNear } from "../desk/data";
import { Badge, Button, ButtonLink, desk, Empty, Facts, Item, kit, List, Note, PageHead, Panel, Search, Select, Stepper, Tabs, useSort } from "../kit";
import { useOwnFarm } from "../land/own";
import { clock, fill, rupee, shortDay } from "../words";
import { useLoad } from "./data";
import { useReport } from "./last";
import { above, gapOf, mandisFrom, middle, nameOf, splitOdd, wanted, type Filters, type Mandi } from "./mandi";
import { Nav } from "./Nav";
import { PriceField } from "./PriceField";
import { setTrade, useTrade } from "./store";
import s from "./prices.module.css";

export const inRange = (day: string | null | undefined) => (day && /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= marketDay(35) && day <= marketDay() ? day : "latest");
/** Stars live with the farmer's other bookmarks, so Today and the assistant see the same mandis. */
export function useStars() {
  const mine = useDemo((x) => x.bookmarks), set = useDemo((x) => x.set);
  return { mine, flip: (id: string) => { const now = useDemo.getState().bookmarks; set("bookmarks", now.includes(id) ? now.filter((x) => x !== id) : [...now, id]); } };
}

export function Prices() {
  const q = useSearchParams();
  return <Board key={q.toString()} place={q.get("district") ?? ""} crop={q.get("crop") ?? ""} day={inRange(q.get("day"))} />;
}

function Board({ place, crop, day: first }: { place: string; crop: string; day: string }) {
  const { d } = useI18n();
  const t = d.inside.trade.prices;
  const [day, setDay] = useState(first);
  const [f, setF] = useState<Filters>({ place: apDistrictNames.find((n) => n === canonicalDistrict(place)) ?? "all", crop: voiceCrop(crop) ?? (crop || "paddy"), variety: "", grade: "" });
  const [only, setOnly] = useState(false);
  const [find, setFind] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const { mine, flip } = useStars();
  const unit = useTrade((x) => x.unit);
  const { report, old, status, slow, reload } = useReport(day), near = useNear();
  usePageControl("markets", (p) => {
    if (typeof p.day === "string") setDay(p.day === "latest" ? "latest" : inRange(p.day));
    setF((o) => ({
      place: typeof p.district === "string" ? (p.district === "all" ? "all" : apDistrictNames.find((n) => n === canonicalDistrict(p.district as string)) ?? o.place) : o.place,
      crop: typeof p.crop === "string" && p.crop !== "all" ? voiceCrop(p.crop) ?? p.crop : o.crop,
      variety: typeof p.variety === "string" ? (p.variety === "all" ? "" : p.variety) : typeof p.cropFilter === "string" ? (p.cropFilter === "all" ? "" : p.cropFilter) : o.variety,
      grade: typeof p.grade === "string" ? (p.grade === "all" ? "" : p.grade) : o.grade,
    }));
    if (typeof p.watchedOnly === "boolean") setOnly(p.watchedOnly);
    if (typeof p.market === "string") setPicked(p.market === "all" ? null : p.market);
    if (typeof p.toggleWatchMarketId === "string" && p.toggleWatchMarketId) flip(p.toggleWatchMarketId);
    if (Number(p.quantity) > 0) setTrade({ bags: Math.max(1, Math.round(Number(p.quantity) / 0.75)) });
  });

  const rows = report?.rows ?? [], paddy = f.crop === "paddy" || f.crop.startsWith("paddy");
  const inBags = paddy && unit === "bag", u = inBags ? t.perBag : t.perQ;
  const money = (v: number) => rupee(inBags ? perBag(v) : v);
  const found = mandisFrom(rows.filter((r) => wanted(r, f, near ?? [])), report?.day ?? "").filter((m) => !only || mine.includes(m.id));
  const { good, odd } = splitOdd(found);
  const best = good.at(-1), one = good.find((m) => m.id === picked) ?? best;
  const over = good.filter((m) => above(m.now, support.price)).length, mid = middle(good.map((m) => m.now));
  const where = f.place === "near" ? t.where.near : f.place === "all" ? t.where.all : fill(t.where.one, { name: f.place });
  const what = f.crop === "paddy" ? t.paddy : nameOf(f.crop) ?? f.crop;
  const names = (field: "variety" | "grade") => [...new Set(rows.filter((r) => wanted(r, { ...f, variety: "", grade: "" }, near ?? [])).flatMap((r) => (r[field] ? [r[field]!] : [])))].map((id) => ({ id, name: nameOf(id, field === "variety" ? f.crop === "paddy" ? "paddy-common" : f.crop : undefined) ?? t.unnamed })).sort((a, b) => a.name.localeCompare(b.name));
  const crops = [...new Set(rows.map((r) => r.crop).filter((c) => !c.startsWith("paddy")))].map((id) => ({ id, name: nameOf(id)! })).sort((a, b) => a.name.localeCompare(b.name));
  const option = (list: { id: string; name: string }[], v: string) => <>{v && !list.some((x) => x.id === v) && <option value={v}>{nameOf(v) ?? v}</option>}{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</>;
  const change = (p: Partial<Filters>) => { setF((o) => ({ ...o, ...p })); setPicked(null); };
  const read = report ? Date.parse(report.checked) : 0;
  const title = best ? fill(good.length === 1 ? t.leadOne : t.lead, { what, price: money(best.now), unit: u, name: best.name, where }) : report ? fill(t.quiet, { what: what.toLowerCase(), where }) : status === "error" ? t.down : t.wait;
  const note = best ? `${paddy ? fill(good.length === 1 ? (over ? t.overAll : t.underOne) : over === 1 ? t.overOne : over ? t.over : t.under, { n: over, m: good.length, price: money(support.price) }) : fill(t.many, { n: good.length })} ${mid !== null && good.length > 2 ? fill(t.mid, { price: money(mid) }) : ""}` : report ? t.quietNote : status === "error" ? t.downNote : slow ? t.slow : t.waitNote;
  return (
    <>
      <div className={s.top}><Nav of="markets" />{paddy && <span className={desk.wideOnly}><Units /></span>}</div>
      <div className={s.lead}><PageHead title={title} note={note}>{paddy && <ButtonLink look="main" icon={Scale} href={sell(one)}>{t.compare}</ButtonLink>}</PageHead></div>
      <div className={s.filters} data-more={more || !!(f.variety || f.grade || only || day !== "latest") || undefined}>
        <Pick label={t.place} value={f.place} set={(x) => change({ place: x })}><option value="all">{t.places.all}</option>{near && <option value="near">{t.places.near}</option>}{apDistrictNames.map((n) => <option key={n} value={n}>{n}</option>)}</Pick>
        <Pick label={t.crop} value={f.crop} set={(x) => change({ crop: x, variety: "", grade: "" })}><option value="paddy">{t.paddy}</option>{option(crops, f.crop === "paddy" ? "" : f.crop)}</Pick>
        <button type="button" className={s.moreOf} aria-expanded={more} aria-label={t.more} onClick={() => setMore(!more)}><SlidersHorizontal size={19} aria-hidden="true" /></button>
        <Pick label={t.variety} value={f.variety} set={(x) => change({ variety: x })}><option value="">{t.every}</option>{option(names("variety"), f.variety)}</Pick>
        <Pick label={t.grade} value={f.grade} set={(x) => change({ grade: x })}><option value="">{t.every}</option>{option(names("grade"), f.grade)}</Pick>
        <Pick label={t.day} value={day} set={(x) => { setDay(x); setPicked(null); }}><option value="latest">{t.newest}</option>{Array.from({ length: 36 }, (_, i) => marketDay(i)).map((x) => <option key={x} value={x}>{shortDay(x)}</option>)}</Pick>
        <Button icon={Star} className={s.mine} aria-pressed={only} onClick={() => setOnly(!only)}>{t.mine}</Button>
        {paddy && <span className={`${desk.phoneOnly} ${s.units}`}><Units name="phone" /></span>}
      </div>
      {!report ? (status === "error" ? <Down reload={reload} day={day} latest={() => setDay("latest")} /> : <Waiting slow={slow} />) : <>
        {old && <div className={s.said}><Note tone="warn" icon={CloudOff}>{fill(status === "error" ? t.old : t.oldLoading, { day: shortDay(report.day), time: `${shortDay(new Date(read + 198e5).toISOString().slice(0, 10))}, ${clock(read)}` })} {status === "error" && <button type="button" className={s.link} onClick={reload}>{t.again}</button>}</Note></div>}
        {!best ? <Panel id="none" title={t.fieldTitle}><Empty icon={CalendarX} title={title} note={only && !mine.length ? t.noStars : t.quietNote}>{only ? <Button onClick={() => setOnly(false)}>{t.showAll}</Button> : day !== "latest" ? <Button onClick={() => setDay("latest")}>{t.toNewest}</Button> : f.place !== "all" ? <Button onClick={() => change({ place: "all" })}>{t.wholeState}</Button> : f.variety || f.grade ? <Button onClick={() => change({ variety: "", grade: "" })}>{t.anyVariety}</Button> : null}</Empty></Panel> : (
          <div className={kit.grid}>
            <Panel id="field" title={t.fieldTitle} note={t.fieldNote} className={desk.w8}>
              <PriceField all={good} support={paddy ? support.price : null} on={one!.id} pick={setPicked} mine={mine} money={money} govt={fill(d.inside.stage.board.govt, { price: money(support.price) })} label={t.fieldLabel} ends={[fill(t.lowest, { name: good[0]!.name }), fill(t.highest, { name: best.name })]} />
              <ul className={desk.legend}>{paddy ? <><li><i data-kind="box" style={{ "--tone": "#17794c" } as React.CSSProperties} />{t.above}</li><li><i data-kind="box" style={{ "--tone": "#a8bdb1" } as React.CSSProperties} />{t.below}</li></> : null}<li><i data-kind="box" style={{ "--tone": "#e3a62b" } as React.CSSProperties} />{t.starred}</li><li className={desk.unit}>{t.each}</li></ul>
            </Panel>
            <One m={one!} money={money} unit={u} paddy={paddy} starred={mine.includes(one!.id)} flip={() => flip(one!.id)} />
            <All rows={[...good, ...odd]} odd={odd} money={money} paddy={paddy} unit={u} find={find} setFind={setFind} mine={mine} flip={flip} pick={setPicked} />
          </div>
        )}
        <footer className={s.source}>
          <p>{fill(t.source, { day: report.coverage ? `${shortDay(report.coverage.from)} to ${shortDay(report.day)}` : shortDay(report.day), time: `${shortDay(new Date(read + 198e5).toISOString().slice(0, 10))}, ${clock(read)}` })}{report.rejected > 0 && ` ${fill(t.rejected, { n: report.rejected })}`}{!!report.disagreements && ` ${fill(t.disagree, { n: report.disagreements })}`} {paddy && t.fine} <button type="button" className={s.link} onClick={reload}><RefreshCw size={13} aria-hidden="true" />{t.refresh}</button></p>
          <p>{t.links.map((x) => <a key={x.href} href={x.href} target="_blank" rel="noreferrer">{x.name}</a>)}</p>
        </footer>
      </>}
    </>
  );
}
const sell = (m?: Mandi) => `/app/markets/harvest${m ? `?mandi=${encodeURIComponent(m.id)}` : ""}`;
/** Bags or quintals: one choice for every page about selling. */
export function Units({ name = "" }: { name?: string }) {
  const { d } = useI18n();
  const t = d.inside.stage.units, unit = useTrade((x) => x.unit);
  return <Tabs name={`${t.name}${name && " "}`} on={unit} set={(x) => setTrade({ unit: x })} items={[{ id: "bag", label: t.bag }, { id: "q", label: t.q }]} />;
}
export const Pick = ({ label, value, set, children }: { label: string; value: string; set: (x: string) => void; children: React.ReactNode }) => <label className={s.pick}><span>{label}</span><Select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>{children}</Select></label>;

/** The mandi in the hand: its price against the government's, and what the farmer's own bags would fetch there. */
function One({ m, money, unit, paddy, starred, flip }: { m: Mandi; money: (v: number) => string; unit: string; paddy: boolean; starred: boolean; flip: () => void }) {
  const { d } = useI18n();
  const t = d.inside.trade.prices.one;
  const { bags } = useLoad();
  const inBags = useTrade((x) => x.unit) === "bag", by = gapOf(m.now, support.price, (v) => (inBags ? perBag(v) : v));
  return (
    <Panel id="one" title={m.name} note={fill(t.at, { district: m.district, day: shortDay(m.day) })} className={desk.w4} tools={<StarButton on={starred} name={m.name} flip={flip} />}>
      <p className={s.price}><strong>{money(m.now)}</strong><span>{unit}</span></p>
      {paddy && <Badge tone={by > 0 ? "good" : by < 0 ? "warn" : "plain"}>{fill(by > 0 ? t.above : by < 0 ? t.below : t.same, { n: rupee(Math.abs(by)) })}</Badge>}
      <Facts rows={[[t.range, m.low === m.high ? t.oneRange : `${money(m.low)} to ${money(m.high)}`], [t.kind, [nameOf(m.variety, m.crop) ?? d.inside.trade.prices.unnamed, nameOf(m.grade)].filter(Boolean).join(", ")]]} />
      {paddy && <div className={s.bags}><p><span>{t.bags}</span><Stepper label={t.bags} value={bags} set={(n) => setTrade({ bags: n })} min={1} max={3000} step={5} unit={bags === 1 ? t.bagOne : t.bagUnit} /></p>{bags > 0 && <p><span>{t.gross}</span><strong>{rupee(perBag(m.now) * bags)}</strong></p>}<small>{t.grossNote}</small></div>}
      <Link className={desk.go} href={`/app/markets/${encodeURIComponent(m.id)}?day=${m.day}`}>{t.open}<ArrowRight size={16} aria-hidden="true" /></Link>
      {paddy && <span className={`${desk.phoneOnly} ${s.also}`}><ButtonLink icon={Scale} href={sell(m)}>{d.inside.trade.prices.compare}</ButtonLink></span>}
    </Panel>
  );
}
export function StarButton({ on, name, flip }: { on: boolean; name: string; flip: () => void }) {
  const { d } = useI18n();
  const t = d.inside.trade.prices;
  return <button type="button" className={s.star} aria-pressed={on} aria-label={fill(on ? t.unstar : t.star, { name })} title={fill(on ? t.unstar : t.star, { name })} onClick={flip}><Star size={19} strokeWidth={1.9} aria-hidden="true" /></button>;
}

function All({ rows, odd, money, paddy, unit, find, setFind, mine, flip, pick }: { rows: Mandi[]; odd: Mandi[]; money: (v: number) => string; paddy: boolean; unit: string; find: string; setFind: (x: string) => void; mine: string[]; flip: (id: string) => void; pick: (id: string) => void }) {
  const { d } = useI18n();
  const t = d.inside.trade.prices, c = t.cols;
  const [most, setMost] = useState(20);
  const words = find.trim().toLowerCase();
  const hit = rows.filter((m) => !words || `${m.name} ${m.district} ${nameOf(m.variety, m.crop) ?? ""}`.toLowerCase().includes(words));
  const { sorted, th } = useSort(hit, { name: (m) => m.name, what: (m) => nameOf(m.variety, m.crop) ?? "", price: (m) => (odd.includes(m) ? null : m.now), by: (m) => (odd.includes(m) ? null : m.now - support.price), day: (m) => m.day }, { by: "price", down: true });
  const shown = sorted.slice(0, most);
  const inBags = useTrade((x) => x.unit) === "bag";
  const by = (m: Mandi) => { const v = gapOf(m.now, support.price, (x) => (inBags ? perBag(x) : x)); return odd.includes(m) ? <Badge tone="warn">{t.odd}</Badge> : v === 0 ? <span className={desk.quiet}>{t.same}</span> : <span className={v > 0 ? desk.up : desk.down}>{v > 0 ? "+" : ""}{rupee(v)}</span>; };
  const kind = (m: Mandi) => [nameOf(m.variety, m.crop) ?? t.unnamed, nameOf(m.grade)].filter(Boolean).join(", ");
  const href = (m: Mandi) => `/app/markets/${encodeURIComponent(m.id)}?day=${m.day}`;
  return (
    <Panel id="all" title={fill(rows.length === 1 ? t.listOne : t.list, { n: rows.length })} note={fill(t.listNote, { unit })} className={desk.w12} flush>
      <div className={s.find}><Search value={find} set={(x) => { setFind(x); setMost(20); }} label={t.find} /></div>
      {!hit.length ? <Empty icon={SearchX} title={fill(t.noHit, { q: find })}><Button onClick={() => setFind("")}>{t.showAll}</Button></Empty> : <>
        <div className={`${desk.scroll} ${desk.wideOnly}`}><table className={desk.table}><thead><tr><th scope="col"><span className="sr">{t.mine}</span></th>{th("name", c.name)}{th("what", c.what)}{th("price", c.price, true)}{paddy && th("by", c.by, true)}<th scope="col" data-n="">{c.range}</th>{th("day", c.day, true)}</tr></thead>
          <tbody>{shown.map((m) => <tr key={m.id} onPointerEnter={() => !odd.includes(m) && pick(m.id)}><td><StarButton on={mine.includes(m.id)} name={m.name} flip={() => flip(m.id)} /></td><th scope="row"><Link className={s.name} href={href(m)}>{m.name}</Link><small>{m.district}</small></th><td>{kind(m)}{m.of > 1 && <small>{fill(t.of, { n: m.of })}</small>}</td><td data-n=""><strong>{money(m.now)}</strong></td>{paddy && <td data-n="">{by(m)}</td>}<td data-n="">{m.low === m.high ? "–" : `${money(m.low)} to ${money(m.high)}`}</td><td data-n="">{shortDay(m.day)}</td></tr>)}</tbody></table></div>
        <ul className={`${desk.phoneOnly} ${s.cards}`}>{shown.map((m) => <li key={m.id}><StarButton on={mine.includes(m.id)} name={m.name} flip={() => flip(m.id)} /><Link href={href(m)}><span><strong>{m.name}</strong><small>{m.district}, {shortDay(m.day)}</small></span><span><strong>{money(m.now)}</strong><small>{paddy ? by(m) : kind(m)}</small></span></Link></li>)}</ul>
        {hit.length > most && <button type="button" className={s.moreRows} onClick={() => setMost(most + 40)}>{fill(t.moreRows, { n: Math.min(40, hit.length - most) })}</button>}
      </>}
    </Panel>
  );
}

/** The shape of the field while the report is being read. */
function Waiting({ slow }: { slow: boolean }) {
  const { d } = useI18n();
  const t = d.inside.trade.prices;
  return <section className={s.waiting} role="status"><div aria-hidden="true">{Array.from({ length: 48 }, (_, i) => <i key={i} style={{ height: `${34 + i * 1.1 + ((i * 37) % 11)}%`, "--i": i } as React.CSSProperties} />)}</div><p>{slow ? t.slow : t.waitNote}</p></section>;
}

/** No report and none kept: the one true price that needs no connection, and the sample yards, marked as such. */
function Down({ reload, day, latest }: { reload: () => void; day: string; latest: () => void }) {
  const { d } = useI18n();
  const t = d.inside.trade.prices;
  const yards = useYardPrices(), own = useOwnFarm();
  return (
    <div className={kit.grid}>
      <Panel id="down" title={t.fieldTitle} className={desk.w8}><Empty icon={CloudOff} title={t.down} note={t.downNote}><Button look="main" icon={RefreshCw} onClick={reload}>{t.again}</Button>{day !== "latest" && <Button look="plain" onClick={latest}>{t.toNewest}</Button>}</Empty></Panel>
      <div className={`${desk.w4} ${kit.stack}`}>
        <Panel id="govt" title={t.govtTitle}><p className={s.price}><strong>{rupee(perBag(support.price))}</strong><span>{t.perBag}</span></p><p className={desk.quiet}>{fill(t.govtNote, { q: rupee(support.price), season: support.season, n: support.water })}</p></Panel>
        {!own && <Panel id="sample" title={t.sampleTitle} note={t.sampleNote} tools={<Badge tone="plain">{t.sample}</Badge>} flush><List>{yards.map((y) => <Item key={y.id} icon={Store} title={y.name} note={fill(t.km, { n: y.km })} end={rupee(perBag(y.days.findLast((x) => x.price)?.price ?? 0))} href={`/app/markets/${y.id}`} />)}</List></Panel>}
      </div>
    </div>
  );
}
