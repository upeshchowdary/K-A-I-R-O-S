"use client";
/** Which shop is cheapest for the amount I need? Slide the amount: packs, delivery and the order of the shops change with it. */
import { ArrowRight, MessageCircleQuestion, Plus, Store, Trash2, Users } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "@/inside/Link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, type CSSProperties } from "react";
import { useToday } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import { parseRupees } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useHydrated } from "@/lib/store";
import { Badge, Button, Choice, desk, Drawer, Empty, Facts, Field, Ghost, Input, kit, Lined, PageHead, Panel, say, Select, Switch, Tile } from "../kit";
import { fill, shortDay } from "../words";
import { cheapest, cover, useGroups, useProducts, useShed, useShops, type Kind, type Shop } from "./data";
import { grams, MOST_G, MOST_PAISE, type SizeUnit } from "./judge";
import { Sack } from "./Sack";
import { money, share, shutSheet, turnTo, weight } from "./say";
import { keep, makeSlip, uid } from "./store";
import s from "./shops.module.css";

const GOODS = "#d9820f", CARRY = "#7a4705";

export function Shops() {
  const ready = useHydrated(), { d } = useI18n();
  if (!ready) return <><PageHead title={d.inside.supply.shops.list} back={{ href: "/app/inputs", label: d.inside.supply.back }} /><Ghost h="30rem" /></>;
  return <Compare />;
}

function Compare() {
  const { d } = useI18n(), t = d.inside.supply.shops;
  const params = useSearchParams();
  const shed = useShed(), extra = useProducts().filter((p) => !shed.some((x) => x.id === p.id) && p.id !== "prd-herb-y" && p.id !== "pack");
  const all = [...shed.map((x) => ({ id: x.id, name: x.name, kind: x.kind, wet: x.wet, packG: x.packG, shortG: x.shortG })), ...extra.map((x) => ({ ...x, shortG: 0 }))];
  const one = all.find((x) => x.id === params.get("product")) ?? all[0]!;
  const [need, setNeed] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<string | null>(null), [adding, setAdding] = useState(params.get("add") === "1");
  const shops = useShops(one.id), good = shops.filter((x) => !x.not), out = shops.filter((x) => x.not);
  const biggest = Math.max(one.packG, one.shortG, 1, ...good.map((x) => x.packG)), step = [10, 50, 100, 500, 1000, 5000, 10_000].find((u) => (biggest * 5) / u <= 50) ?? 50_000, top = Math.ceil((biggest * 5) / step) * step;
  const g = Math.min(top, Math.max(step, need[one.id] ?? (one.shortG || one.packG || step))), set = (n: number) => setNeed((o) => ({ ...o, [one.id]: n }));
  const rows = good.map((x) => ({ x, c: cover(x, g) })).sort((a, b) => a.c.total - b.c.total || a.c.extraG - b.c.extraG);
  const [first, second] = rows;
  // where another shop takes over, looking up from this amount
  const turn = turnAt(good, g, step, top);
  usePageControl("inputs_quotes", (p) => { if (Number(p.needKg) > 0) set(Math.round(Number(p.needKg) * 1000)); if (typeof p.selectedQuoteId === "string" && shops.some((x) => x.id === p.selectedQuoteId)) setOpen(p.selectedQuoteId); });
  const packsOf = (c: { packs: number }, x: Shop) => fill(c.packs === 1 ? t.onePack : t.packs, { n: c.packs, pack: weight(x.packG, one.wet) });
  const title = !first ? fill(t.none, { name: one.name }) : second && second.c.total === first.c.total ? t.tie : fill(t.best, { shop: first.x.shop });
  const note = !first ? t.noneNote : second && second.c.total === first.c.total ? fill(t.tieNote, { total: money(first.c.total), n: weight(g, one.wet), shop: first.x.shop, other: second.x.shop }) : fill(second ? t.bestNote : t.bestAlone, { total: money(first.c.total), n: weight(g, one.wet), packs: packsOf(first.c, first.x), less: second ? money(second.c.total - first.c.total) : "" });
  const ask = async () => {
    const text = fill(t.askText, { n: weight(g, one.wet), name: one.name });
    if (matchMedia("(pointer: coarse)").matches && navigator.share) { try { await navigator.share({ text }); } catch { /* closed without sending */ } return; }
    try { await navigator.clipboard.writeText(text); say(t.copied); } catch { say(t.askFail); }
  };
  const most = Math.max(1, ...rows.map((r) => r.c.total)), unit = [100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000].find((u) => most / u <= 60) ?? 500_000;
  const looked = shops.find((x) => x.id === open);
  return (
    <>
      <PageHead title={title} note={note} back={{ href: "/app/inputs", label: d.inside.supply.back }}><Button look="main" icon={Plus} onClick={() => setAdding(true)}>{t.add}</Button><Button icon={MessageCircleQuestion} onClick={() => void ask()}>{t.ask}</Button></PageHead>
      <Panel id="amount" title={t.amount} tools={<label className={s.pick}><span className="sr">{t.product}</span><Select value={one.id} onChange={(e) => turnTo(`/app/inputs/quotes?product=${e.target.value}`, "replace")}>{all.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></label>}>
        <div className={s.amount}>
          <strong>{weight(g, one.wet)}</strong>
          <div className={s.slide} style={{ "--at": g / top } as CSSProperties}>
            {one.shortG > 0 && one.shortG <= top && <button type="button" className={s.need} style={{ left: `${(one.shortG / top) * 100}%` }} data-end={one.shortG / top > 0.7 || undefined} onClick={() => set(one.shortG)}>{fill(t.short, { n: weight(one.shortG, one.wet) })}</button>}
            <Lined n={top / step} size="l" fills={[{ from: 0, to: g / step, tone: "#157a4c" }]} />
            <input type="range" min={step} max={top} step={step} value={g} aria-label={t.slide} aria-valuetext={weight(g, one.wet)} onChange={(e) => set(Number(e.target.value))} />
            <i aria-hidden="true" />
          </div>
          <p><span>{turn ? fill(t.turn, { n: weight(turn.n, one.wet), shop: turn.shop }) : turn === undefined && first ? fill(t.steady, { shop: first.x.shop, n: weight(top, one.wet) }) : ""}</span><small>{fill(t.line, { n: weight(step, one.wet) })}</small></p>
        </div>
      </Panel>
      <div className={s.gap} />
      <Panel id="list" title={t.list} note={rows.length ? fill(t.listNote, { n: money(unit) }) : undefined} flush tools={shops.some((x) => !x.own) ? <Badge tone="plain">{d.inside.supply.sample}</Badge> : undefined}>
        {rows.length ? <ol className={s.shops}><AnimatePresence initial={false}>{rows.map(({ x, c }, i) => (
          <motion.li key={x.id} layout="position" transition={{ type: "spring", stiffness: 420, damping: 38 }} data-best={i === 0 || undefined}>
            <button type="button" onClick={() => setOpen(x.id)}>
              <Tile icon={Store} tint={i === 0 ? "green" : "plain"} />
              <span className={s.who}><strong>{x.shop}{i === 0 && rows.length > 1 && <Badge tone="good">{t.tag}</Badge>}{x.own && <Badge tone="info">{t.mine}</Badge>}{x.credit && <Badge tone="warn">{t.credit}</Badge>}</strong><small>{packsOf(c, x)}, {c.extraG > 0 ? fill(t.over, { n: weight(c.extraG, one.wet) }) : t.exact}</small></span>
              <Packs n={c.packs} packG={x.packG} needG={g} kind={one.kind} />
              <span className={s.lines}><Lined n={Math.max(1, most / unit)} size="l" fills={[{ from: 0, to: c.goods / unit, tone: GOODS }, { from: c.goods / unit, to: c.total / unit, tone: CARRY }]} /></span>
              <span className={s.sum}><strong>{money(c.total)}</strong><small>{i === 0 ? `${money(c.perKg)} a ${one.wet ? "litre" : "kg"}` : c.total === first!.c.total ? t.same : fill(t.more, { n: money(c.total - first!.c.total) })}</small></span>
            </button>
          </motion.li>
        ))}</AnimatePresence></ol> : <Empty icon={Store} title={t.first} note={t.firstNote}><Button look="main" icon={Plus} onClick={() => setAdding(true)}>{t.add}</Button></Empty>}
        {rows.length > 0 && <ul className={`${desk.legend} ${s.key}`}><li><i data-kind="box" style={{ "--tone": GOODS } as CSSProperties} />{t.goods}</li><li><i data-kind="box" style={{ "--tone": CARRY } as CSSProperties} />{t.delivery}</li></ul>}
        <Together productId={one.id} />
      </Panel>
      {out.length > 0 && <><div className={s.gap} /><Panel id="out" title={t.out} flush><ul className={s.out}>{out.map((x) => <li key={x.id}><p><strong>{x.shop}</strong><small>{fill(t.why[x.not!]!, { day: x.until ? shortDay(x.until) : "" })}</small></p><span>{fill(t.say, { total: money(x.price + x.delivery), pack: weight(x.packG, one.wet) })}</span>{x.own && <Button look="plain" icon={Trash2} aria-label={`${t.sum.drop}: ${x.shop}`} onClick={() => say(t.sum.dropped, keep("quotes", (o) => o.filter((q) => q.id !== x.id)))}>{""}</Button>}</li>)}</ul></Panel></>}
      {looked && <Offer x={looked} g={g} name={one.name} wet={one.wet} close={() => setOpen(null)} />}
      {adding && <AddPrice product={one} close={() => { setAdding(false); if (params.get("add")) turnTo(`/app/inputs/quotes?product=${one.id}`, "replace"); }} />}
    </>
  );
}

/** The first amount above this one at which another shop becomes cheaper; undefined when none does, null when there is only one shop. */
function turnAt(good: Shop[], g: number, step: number, top: number) {
  if (good.length < 2) return null;
  const now = cheapest(good, g)!.s;
  for (let n = g + step; n <= top; n += step) { const b = cheapest(good, n)!; if (b.s.id !== now.id && b.c.total < cover(now, n).total) return { n, shop: b.s.shop }; }
  return undefined;
}

/** The packs to carry home: what is needed in green, what is over in pale lines. */
function Packs({ n, packG, needG, kind }: { n: number; packG: number; needG: number; kind: Kind }) {
  const shown = Math.min(n, 4), { d } = useI18n();
  return <span className={s.packs} aria-hidden="true">{Array.from({ length: shown }, (_, i) => { const used = Math.max(0, Math.min(packG, needG - i * packG)); return <i key={i}><Sack still kind={kind} needG={packG} line={packG / 8} haveG={used} comingG={packG - used} /></i>; })}{n > shown && <b>{fill(d.inside.supply.shops.rest, { n: n - shown })}</b>}</span>;
}

function Together({ productId }: { productId: string }) {
  const { d } = useI18n(), t = d.inside.supply.shops;
  const mate = useGroups().find((x) => x.g.productId === productId), now = mate?.now();
  if (!mate || !now?.cost) return null;
  return <Link href={`/app/inputs/groups/${mate.g.id}`} className={s.mate}><Tile icon={Users} tint="amber" /><span><strong>{t.together}</strong><small>{fill(t.togetherNote, { n: share(now.mine, mate.g.unit, d.inside.supply.groups.units), total: money(now.cost) })}</small></span><ArrowRight size={17} aria-hidden="true" /></Link>;
}

function Offer({ x, g, name, wet, close }: { x: Shop; g: number; name: string; wet: boolean; close: () => void }) {
  const { d } = useI18n(), t = d.inside.supply.shops, w = t.sum;
  const router = useRouter(), today = useToday(), c = cover(x, g);
  const slip = () => {
    const id = makeSlip({ day: today, from: "quote", href: `/app/inputs/quotes?product=${x.productId}`, productId: x.productId, name, wet, shop: x.shop, packG: x.packG, packs: c.packs, goods: c.goods, delivery: x.delivery, until: x.until, credit: x.credit, terms: t.terms[x.id] ?? "", open: [] });
    say(d.inside.supply.check.slipMade); router.push(`/app/actions/${id}`);
  };
  return (
    <Drawer title={x.shop} note={`${weight(c.g, wet)} ${name}`} close={close}>
      <dl className={desk.sum}><div><dt>{fill(w.goods, { n: c.packs, price: money(x.price) })}</dt><dd>{money(c.goods)}</dd></div><div><dt>{w.delivery}</dt><dd>{money(x.delivery)}</dd></div><div data-total=""><dt>{w.total}</dt><dd>{money(c.total)}</dd></div></dl>
      <Facts rows={[[fill(w.kilo, { per: wet ? "litre" : "kg" }), money(c.perKg)], [w.until, x.until ? shortDay(x.until) : w.noUntil], [w.pay, x.credit ? t.credit : w.cash], ...(t.terms[x.id] ? [[w.terms, t.terms[x.id]] as [string, string]] : [])]} />
      <div className={kit.foot}>{x.own && <Button look="plain" icon={Trash2} onClick={() => { say(w.dropped, keep("quotes", (o) => o.filter((q) => q.id !== x.id))); shutSheet(); }}>{w.drop}</Button>}<Button look="main" big onClick={slip}>{w.slip}</Button></div>
    </Drawer>
  );
}

function AddPrice({ product: p, close }: { product: { id: string; name: string; wet: boolean; packG: number }; close: () => void }) {
  const { d } = useI18n(), t = d.inside.supply.shops.form, w = d.inside.supply.check.wrong, today = useToday();
  const [f, setF] = useState({ shop: "", size: p.packG ? String(p.packG >= 1000 ? p.packG / 1000 : p.packG) : "", unit: (p.wet ? (p.packG >= 1000 ? "l" : "ml") : p.packG >= 1000 || !p.packG ? "kg" : "g") as SizeUnit, price: "", delivery: "0", until: "", sealed: true, credit: false }), [tried, setTried] = useState(false);
  const sent = useRef(false), put = (x: Partial<typeof f>) => setF((o) => ({ ...o, ...x }));
  const packG = grams(f.size, f.unit), price = parseRupees(f.price), delivery = f.delivery.trim() === "" ? null : parseRupees(f.delivery);
  const wrong = { shop: f.shop.trim().length < 2 ? t.shopBad : undefined, size: packG === null ? w.sizeBad : packG > MOST_G ? w.tooMuch : undefined, price: f.price.trim() === "" ? t.priceBad : price === null ? w.priceBad : price === 0 ? w.priceZero : price > MOST_PAISE ? w.priceBig : undefined, delivery: f.delivery.trim() === "" ? w.delivery : delivery === null ? w.priceBad : delivery > MOST_PAISE ? w.priceBig : undefined, until: f.until && f.until < today ? t.untilBad : undefined };
  const save = (e: React.FormEvent) => {
    e.preventDefault(); setTried(true);
    if (sent.current || Object.values(wrong).some(Boolean)) return;
    sent.current = true; // the sheet needs a moment to slide away: a second tap is not a second price
    say(t.saved, keep("quotes", (o) => [{ id: uid("mine"), productId: p.id, shop: f.shop.trim(), packG: packG!, price: price!, delivery: delivery!, until: f.until || null, sealed: f.sealed, credit: f.credit, day: today }, ...o].slice(0, 60))); shutSheet();
  };
  const err = (k: keyof typeof wrong) => (tried ? wrong[k] : undefined);
  return (
    <Drawer title={t.title} note={`${p.name}. ${t.note}`} close={close}>
      <form className={`${kit.form} ${s.form}`} onSubmit={save} noValidate>
        <Field label={t.shop} error={err("shop")}>{(a) => <Input {...a} value={f.shop} maxLength={60} autoComplete="organization" onChange={(e) => put({ shop: e.target.value })} />}</Field>
        <Field label={t.size} error={err("size")}>{(a) => <span className={s.size}><Input {...a} inputMode="decimal" value={f.size} onChange={(e) => put({ size: e.target.value.replace(/[^\d.]/g, "").slice(0, 9) })} /><Select aria-label={t.size} value={f.unit} onChange={(e) => put({ unit: e.target.value as SizeUnit })}>{(p.wet ? ["ml", "l"] as const : ["g", "kg"] as const).map((u) => <option key={u} value={u}>{d.inside.supply.unitNames[u]}</option>)}</Select></span>}</Field>
        <Field label={t.price} hint={t.priceHint} error={err("price")}>{(a) => <Input {...a} before="₹" inputMode="decimal" value={f.price} onChange={(e) => put({ price: e.target.value.slice(0, 12) })} />}</Field>
        <Field label={t.delivery} error={err("delivery")} hint={d.inside.supply.check.form.deliveryHint}>{(a) => <Input {...a} before="₹" inputMode="decimal" value={f.delivery} onChange={(e) => put({ delivery: e.target.value.slice(0, 12) })} />}</Field>
        <Field label={t.until} optional error={err("until")}>{(a) => <Input {...a} type="date" min={today} value={f.until} onChange={(e) => put({ until: e.target.value })} />}</Field>
        <Switch label={t.sealed} note={t.sealedNote} on={f.sealed} set={(v) => put({ sealed: v })} />
        <Choice label={t.pay} on={f.credit ? "credit" : "cash"} set={(v) => put({ credit: v === "credit" })} items={[{ id: "cash", label: d.inside.supply.check.form.cash }, { id: "credit", label: d.inside.supply.check.form.credit }]} />
        <Button type="submit" look="main" big>{t.save}</Button>
      </form>
    </Drawer>
  );
}
