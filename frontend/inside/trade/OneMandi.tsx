"use client";
/** One mandi: what it paid, against the government's price, and what past reports allow us to say about the days ahead. Never which way, never a promise. */
import { ArrowRight, CircleHelp, CloudOff, Handshake, Info, MapPinOff, Scale, TrendingUp } from "lucide-react";
import Link from "@/inside/Link";
import { useParams, useSearchParams } from "next/navigation";
import { useState } from "react";
import { moveDay, useShift } from "@/grain/app/data";
import { useToday } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import { useCatalog } from "@/lib/data";
import { useMandiSeries, useOutlook } from "@/lib/data/forecast";
import { REPORTS_NEEDED } from "@/lib/forecast/rules";
import { direction, inTens, needsMovedNote, type Outlook } from "@/lib/forecast/types";
import { useI18n } from "@/lib/i18n";
import directory from "@/lib/market-districts.json";
import { useYardPrices } from "../board/data";
import { perBag, support } from "../desk/data";
import { Badge, Button, ButtonLink, desk, Empty, Facts, Ghost, Item, kit, List, Note, PageHead, Panel, Select, Tabs } from "../kit";
import { useOwnFarm } from "../land/own";
import { fill, rupee, shortDay } from "../words";
import { useReport } from "./last";
import { gapOf, nameOf, yardName } from "./mandi";
import { Nav } from "./Nav";
import { PriceChart } from "./PriceChart";
import { inRange, StarButton, Units, useStars } from "./Prices";
import { useTrade } from "./store";
import s from "./mandi.module.css";
import p2 from "./prices.module.css";

const homes = directory.marketDistricts as Record<string, string>, districts = directory.districts as Record<string, string>;
interface Kind { crop: string; variety: string | null; grade: string | null }
const keyOf = (k: Kind) => JSON.stringify([k.crop, k.variety, k.grade]);
const isPaddy = (crop: string) => crop.startsWith("paddy");

export function Mandi() {
  const id = decodeURIComponent(useParams<{ id: string }>().id);
  const { d } = useI18n(), own = useOwnFarm();
  const t = d.inside.trade.mandi;
  if (/^IN-AP\.mkt\.[a-z0-9-]+$/.test(id)) return <Live key={id} id={id} />;
  // the sample farm's yards are nowhere near anybody's own farm
  if (!own && /^mkt-(guntur|tenali|ponnur|bapatla)$/.test(id)) return <Yard key={id} id={id} />;
  return <><Nav of="markets" /><PageHead title={t.unknown} note={t.unknownNote} back={{ href: "/app/markets", label: t.back }} /><Panel id="gone" title={t.unknown}><Empty icon={MapPinOff} title={t.unknown} note={t.unknownNote}><ButtonLink look="main" href="/app/markets">{t.back}</ButtonLink></Empty></Panel></>;
}

/** Prices in the unit the farmer chose; a range is rounded outwards, so rounding never makes it narrower. */
function useUnit(crop: string) {
  const { d } = useI18n();
  const unit = useTrade((x) => x.unit), bag = unit === "bag" && isPaddy(crop), k = bag ? 0.75 : 1;
  return { bag, /** paddy's unit, whichever crop the page is on */ per: unit === "bag" ? d.inside.trade.prices.perBag : d.inside.trade.prices.perQ, word: bag ? d.inside.trade.prices.perBag : d.inside.trade.prices.perQ, v: (q: number) => (bag ? perBag(q) : q), money: (q: number) => rupee(bag ? perBag(q) : q), low: (paise: number) => Math.floor((paise * k) / 100), high: (paise: number) => Math.ceil((paise * k) / 100) };
}

function Live({ id }: { id: string }) {
  const { d } = useI18n();
  const t = d.inside.trade.mandi, u0 = d.inside.trade.prices;
  const { report } = useReport(inRange(useSearchParams().get("day")));
  const list = useMandiSeries(id);
  const { mine, flip } = useStars();
  const [want, setWant] = useState<string | null>(null);
  const [span, setSpan] = useState<"d30" | "d90">("d90");
  const rows = (report?.rows ?? []).filter((r) => r.id === id).sort((a, b) => Number(isPaddy(b.crop)) - Number(isPaddy(a.crop)) || Number(b.modal) - Number(a.modal));
  const followed = list.data?.series ?? [];
  // paddy first: what is in the newest report and followed for long enough, then what is only in the report, then what was only reported before
  const both = (x: Kind) => rows.some((r) => keyOf(r) === keyOf(x)), paddies = followed.filter((x) => isPaddy(x.crop));
  const kinds: Kind[] = [...new Map([...paddies.filter(both).sort((a, b) => b.modal - a.modal), ...rows.filter((x) => isPaddy(x.crop)), ...paddies, ...followed.filter(both), ...followed, ...rows].map((x) => [keyOf(x), { crop: x.crop, variety: x.variety, grade: x.grade }])).values()];
  const kind = kinds.find((k) => keyOf(k) === want) ?? kinds[0] ?? null;
  const same = kind && followed.some((x) => keyOf(x) === keyOf(kind)) ? kind : null;
  const answer = useOutlook(same ? { market: id, ...same } : null);
  usePageControl("market_detail", (p) => {
    if (Number(p.hist) === 14) setSpan("d30"); if (Number(p.hist) === 35) setSpan("d90");
    if (p.toggleWatch === true) flip(id);
    const word = (x: unknown) => (typeof x === "string" && x !== "all" ? x.toLowerCase().replace(/[^a-z0-9]/g, "") : "");
    const c = word(p.crop), v = word(p.variety), g = word(p.grade);
    if (c || v || g) { const hit = kinds.find((k) => (!c || word(k.crop).includes(c)) && (!v || word(k.variety).includes(v)) && (!g || word(k.grade).endsWith(g))); if (hit) setWant(keyOf(hit)); }
  });
  const crop = kind?.crop ?? "paddy", u = useUnit(crop);
  const name = rows[0] ? yardName(rows[0].market) : nameOf(`x.${id.split(".").at(-1)!.replace(/-apmc$/, "")}`)!;
  const place = districts[homes[id] ?? ""] ?? rows[0]?.district ?? "";
  const o = answer.data, now = rows.find((r) => kind && keyOf(r) === keyOf(kind)), follow = followed.find((x) => kind && keyOf(x) === keyOf(kind));
  // the newest word on this price, wherever it stands: the outlook can be a day or two behind the report
  const last = [now && { day: now.reportedDay ?? report!.day, price: Number(now.modal) }, o?.last && { day: o.last.date, price: o.last.modal / 100 }, follow && { day: follow.last, price: follow.modal / 100 }].filter((x) => !!x).sort((a, b) => b.day.localeCompare(a.day))[0] ?? null;
  const label = (k: Kind) => [nameOf(k.crop), nameOf(k.variety, k.crop), nameOf(k.grade)].filter(Boolean).join(", ");
  const by = last ? gapOf(last.price, support.price, u.v) : 0;
  const waiting = !kinds.length && (list.status === "loading" || !report);
  const title = last ? fill(t.lead, { name, price: u.money(last.price), unit: u.word, what: nameOf(crop)!.toLowerCase() }) : waiting ? t.loading : fill(t.leadNo, { name });
  const note = last ? fill(isPaddy(crop) ? t.note : t.noteOther, { district: place, day: shortDay(last.day), by: fill(by > 0 ? t.above : by < 0 ? t.below : t.same, { n: rupee(Math.abs(by)) }) }) : place ? `${place}` : undefined;
  const cut = o ? o.history.slice(0).filter((h) => span === "d90" || h.date >= new Date(Date.parse(o.today) - 30 * 864e5).toISOString().slice(0, 10)) : [];
  const points = o?.status === "ok" ? o.points.map((x) => ({ ...x, ...inTens(x) })) : [];
  return (
    <>
      <div className={p2.top}><Nav of="markets" />{isPaddy(crop) && <span><Units /></span>}</div>
      <PageHead title={title} note={note} back={{ href: "/app/markets", label: t.back }}><span className={s.star}><StarButton on={mine.includes(id)} name={name} flip={() => flip(id)} />{t.star}</span>{isPaddy(crop) && <ButtonLink look="main" icon={Scale} href={`/app/markets/harvest?mandi=${encodeURIComponent(id)}`}>{t.compare}</ButtonLink>}</PageHead>
      {kinds.length > 1 && <label className={s.pick}><span>{t.pick}</span><Select value={kind ? keyOf(kind) : ""} onChange={(e) => setWant(e.target.value)}>{kinds.map((k) => <option key={keyOf(k)} value={keyOf(k)}>{label(k)}</option>)}</Select></label>}
      <div className={`${kit.grid} ${s.two}`}>
        <Panel id="paid" title={t.chart} note={points.length ? t.chartNote : t.chartBare} className={desk.w8} tools={<Tabs name={t.chart} on={span} set={setSpan} items={(["d30", "d90"] as const).map((x) => ({ id: x, label: t.spans[x] }))} />} table={cut.length ? { head: t.table, rows: [...cut].reverse().map((h) => [shortDay(h.date), u.money(h.modal / 100)]) } : undefined}>
          {cut.length > 1 ? <PriceChart key={`${span}${keyOf(kind!)}`} seen={cut.map((h) => ({ day: h.date, price: u.v(h.modal / 100) }))} ahead={points.map((x) => ({ day: x.date, low: u.low(x.low), high: u.high(x.high) }))} support={isPaddy(crop) ? u.v(support.price) : null} money={rupee} label={title} />
            : waiting || (same && answer.status === "loading") ? <Ghost h="19rem" /> : <Empty icon={TrendingUp} title={t.few} />}
        </Panel>
        <div className={`${desk.w4} ${kit.stack} ${s.right}`}>
          <Next o={o} state={{ failed: (list.status === "error" && !list.data) || (answer.status === "error" && !o), reading: !!list.data?.reading, unread: list.data?.unread.length ?? 0, followed: !!same, loading: list.status === "loading" || (!!same && answer.status === "loading") }} retry={() => { list.reload(); answer.reload(); }} crop={crop} />
          <Panel id="bids" title={t.bids}><Note icon={Handshake}>{t.noBids}</Note><Link className={s.more} href="/app/markets/supply">{t.supply}<ArrowRight size={16} aria-hidden="true" /></Link></Panel>
        </div>
        <Panel id="today" title={rows[0] ? fill(t.today, { day: shortDay(rows[0].reportedDay ?? report!.day) }) : fill(t.today, { day: report ? shortDay(report.day) : "" })} note={rows.length ? t.todayNote : undefined} className={desk.w8} flush>
          {rows.length ? <ul className={s.rows}>{rows.map((r) => { const k = keyOf(r), m = isPaddy(r.crop) ? u.money : rupee, low = Number(r.min ?? r.modal), high = Number(r.max ?? r.modal), at = high > low ? ((Number(r.modal) - low) / (high - low)) * 100 : 50; return <li key={k} data-on={(kind && k === keyOf(kind)) || undefined}><button type="button" onClick={() => setWant(k)}><span><strong>{nameOf(r.crop)}</strong><small>{[nameOf(r.variety, r.crop) ?? u0.unnamed, nameOf(r.grade)].filter(Boolean).join(", ")}</small></span><span className={s.span} aria-hidden="true">{high > low && <><small>{m(low)}</small><i><u style={{ left: `${at}%` }} /></i><small>{m(high)}</small></>}</span><b>{m(Number(r.modal))}<small>{isPaddy(r.crop) ? u.per : u0.perQ}</small></b></button></li>; })}</ul>
            : <Empty icon={CircleHelp} title={t.none} />}
        </Panel>
      </div>
    </>
  );
}

/** The outlook in its own checked sentences: about the same, or either way. The range, how often such ranges held, the price it starts from, and what it cannot know. */
function Next({ o, state, retry, crop }: { o: Outlook | null; state: { failed: boolean; reading: boolean; unread: number; followed: boolean; loading: boolean }; retry: () => void; crop: string }) {
  const { d } = useI18n();
  const t = d.outlook, k = d.inside.trade.mandi, u = useUnit(crop);
  const refuse = (title: string, body: string, wait?: boolean) => <div className={s.no} aria-live="polite">{wait && <span className={s.reading} aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ "--i": i } as React.CSSProperties} />)}</span>}<strong>{title}</strong><p>{body}</p></div>;
  const lastLine = o?.last && fill(t.lastUsed, { price: `${u.money(o.last.modal / 100)} ${u.word}`, date: shortDay(o.last.date) });
  const missing = o && o.unread.length > 0 ? fill(o.unread.length === 1 ? t.unreadOne : t.unreadMany, { n: o.unread.length, date: shortDay(o.unread.at(-1)!) }) : null;
  const inside = () => {
    if (state.failed) return <Empty icon={CloudOff} title={t.failed} note={t.failedBody}><Button onClick={retry}>{t.retry}</Button></Empty>;
    if (state.loading && !o) return <Ghost h="15rem" />;
    if (!state.followed) return !state.unread ? refuse(t.none, t.noneBody) : state.reading ? refuse(t.checking, t.checkingBody, true) : refuse(t.refuse["not-read"].title, t.refuse["not-read"].body);
    if (!o) return <Ghost h="15rem" />;
    if (o.status !== "ok" || !o.last || !o.points.length) { const why = o.status === "ok" ? "not-tested" : o.status; return <>{refuse(t.refuse[why].title, fill(t.refuse[why].body, { ...REPORTS_NEEDED, n28: o.reports.last28, n90: o.reports.last90 }), why === "checking")}{(lastLine || missing) && <p className={s.small}>{[lastLine, missing].filter(Boolean).join(" ")}</p>}</>; }
    const main = o.points.find((p) => p.days === 7) ?? o.points.at(-1)!, far = o.points.at(-1)!, shown = [...new Set([main, far])], how = (p: typeof main) => (p.method === "MODEL" ? t.howModel : fill(t.howSimple, { rule: t.method[p.method].toLowerCase() }));
    return (
      <>
        <p className={s.say}>{fill(t.say[direction(main, o.last.modal)], { days: main.days })}</p>
        <ul className={s.ranges}>{shown.map((p) => { const r = inTens(p), n = Math.round(p.covered * 100); return <li key={p.days}><small>{fill(t.by, { date: shortDay(p.date) })}</small><strong>{fill(t.range, { low: rupee(u.low(r.low)), high: rupee(u.high(r.high)) })}</strong><span>{u.bag ? k.bag : t.perQuintal}</span><p>{fill(t.right, { n, days: p.days })}</p></li>; })}</ul>
        {needsMovedNote(main) && <p className={s.small}>{fill(t.whenMoved, { n: Math.round(main.same * 100), m: Math.round(main.moved * 100) })}</p>}
        <p className={s.small}>{lastLine} {missing} {t.notOffer}</p>
        <details className={s.facts}><summary><Info size={15} aria-hidden="true" />{k.facts}</summary><ul><li>{how(main)} {fill(t.testedOn, { from: shortDay(o.tested.from), to: shortDay(o.tested.to), n: main.checked.toLocaleString("en-IN") })}</li>{far.method !== main.method && <li>{fill(t.by, { date: shortDay(far.date) })}: {how(far)}</li>}<li>{t.cannotKnow}</li><li>{fill(t.source, { source: o.source })}</li></ul></details>
      </>
    );
  };
  return <Panel id="next" title={k.ahead}>{inside()}</Panel>;
}

/** The four yards of the sample farm. Everything on this page is made up, and it says so before it says anything else. */
function Yard({ id }: { id: string }) {
  const { d } = useI18n();
  const t = d.inside.trade.mandi, k = t.sample;
  const { forecast, BIDS } = useCatalog();
  const yard = useYardPrices().find((y) => y.id === id)!, shift = useShift(), today = useToday();
  const { mine, flip } = useStars();
  const [span, setSpan] = useState<"d14" | "d35">("d35"), [days, setDays] = useState<"d7" | "d14">("d7");
  usePageControl("market_detail", (p) => { if (Number(p.hist) === 14) setSpan("d14"); if (Number(p.hist) === 35) setSpan("d35"); if (Number(p.hz) === 7) setDays("d7"); if (Number(p.hz) === 14) setDays("d14"); if (p.toggleWatch === true) flip(id); });
  const u = useUnit("paddy"), last = yard.days.findLast((x) => x.price)!, seen = yard.days.slice(span === "d14" ? -14 : 0);
  const ahead = forecast(id).points.slice(0, days === "d7" ? 7 : 14).map((x) => ({ day: moveDay(x.date, shift), low: u.low(x.p10), high: u.high(x.p90) }));
  const bids = (BIDS[id] ?? []).map((b) => ({ ...b, until: moveDay(b.validTo.slice(0, 10), shift) })).filter((b) => b.until >= today);
  const real = `IN-AP.mkt.${id.slice(4)}-apmc`;
  const title = fill(k.lead, { name: yard.name, price: u.money(last.price!), unit: u.word });
  return (
    <>
      <div className={p2.top}><Nav of="markets" /><span><Units /></span></div>
      <PageHead title={title} note={fill(k.note, { km: yard.km })} back={{ href: "/app/markets", label: t.back }}><span className={s.star}><StarButton on={mine.includes(id)} name={yard.name} flip={() => flip(id)} />{t.star}</span></PageHead>
      {homes[real] && <Link className={s.real} href={`/app/markets/${real}`}><TrendingUp size={19} aria-hidden="true" /><strong>{fill(k.real, { name: yard.name })}</strong><ArrowRight size={17} aria-hidden="true" /></Link>}
      <div className={kit.grid}>
        <Panel id="paid" title={k.chart} note={k.chartNote} className={desk.w8} tools={<Tabs name={k.chart} on={span} set={setSpan} items={(["d14", "d35"] as const).map((x) => ({ id: x, label: k.spans[x] }))} />} table={{ head: t.table, rows: [...seen].reverse().map((x) => [shortDay(x.day), x.price ? u.money(x.price) : k.closed]) }}>
          <PriceChart made key={span + days} seen={seen.map((x) => ({ day: x.day, price: x.price === null ? null : u.v(x.price) }))} ahead={ahead} support={u.v(support.price)} money={rupee} label={title} />
        </Panel>
        <div className={`${desk.w4} ${kit.stack}`}>
          <Panel id="next" title={k.ahead} note={k.aheadNote} tools={<Badge tone="plain">{k.badge}</Badge>}><div className={s.hz}><Tabs name={k.ahead} on={days} set={setDays} items={(["d7", "d14"] as const).map((x) => ({ id: x, label: k.days[x] }))} /></div><Facts rows={[ahead[0]!, ahead.at(-1)!].map((x) => [fill(t.by, { day: shortDay(x.day) }), fill(t.to, { low: rupee(x.low), high: rupee(x.high) })])} /></Panel>
          <Panel id="bids" title={k.bids} tools={<Badge tone="plain">{k.badge}</Badge>} flush={bids.length > 0}>{bids.length ? <List>{bids.map((b) => <Item key={b.id} icon={Handshake} tint="blue" title={b.buyer.en} note={fill(k.bid, { q: b.qtyQ, day: shortDay(b.until) })} end={u.money(b.price / 100)} />)}</List> : <p className={desk.quiet}>{k.noBids}</p>}</Panel>
        </div>
      </div>
    </>
  );
}
