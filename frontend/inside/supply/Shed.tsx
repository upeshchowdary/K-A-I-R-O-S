"use client";
/** What must I buy, and what do I have? The shed's sacks, each filled to the stock against the season's need, then what to buy and where. */
import { ArrowRight, Camera, CircleAlert, ClipboardCheck, PackageSearch, Plus, ReceiptText, ShieldCheck, Store, Users } from "lucide-react";
import Link from "@/inside/Link";
import { useState } from "react";
import { own as mineWords } from "@/lib/i18n/own";
import { useI18n } from "@/lib/i18n";
import { useToday } from "@/grain/app/now";
import { useWaiting } from "../desk/data";
import { Badge, Button, ButtonLink, Choice, desk, Drawer, Empty, Field, Input, Item, kit, Legend, List, PageHead, Panel, say, Stepper } from "../kit";
import { useOwnFarm } from "../land/own";
import { fill, shortDay } from "../words";
import { grams } from "./judge";
import { cheapest, useGroups, useShed, useShops, type Kind, type Shelf } from "./data";
import { Sack } from "./Sack";
import { money, share, shutSheet, tidy, weight } from "./say";
import { keep, uid, useSupply } from "./store";
import s from "./shed.module.css";

export function Shed() {
  const { d } = useI18n(), t = d.inside.supply.shed, farm = useOwnFarm();
  const shed = useShed(), short = shed.filter((x) => x.shortG > 0);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const costs = [useCheapest(short[0]), useCheapest(short[1]), useCheapest(short[2])].slice(0, short.length);
  const known = costs.filter((c) => c !== null), total = known.length ? known.reduce((a, c) => a + c.c.total, 0) : null, bare = short[costs.indexOf(null)];
  const [a, b] = short;
  const title = !a ? t.none : !b ? fill(t.buyOne, { n: weight(a.shortG, a.wet), name: a.name }) : short.length === 2 ? fill(t.buyTwo, { n: weight(a.shortG, a.wet), name: a.name, m: weight(b.shortG, b.wet), other: b.name }) : fill(t.buyMany, { n: short.length });
  const one = shed.find((x) => x.id === open);
  return (
    <>
      <PageHead title={shed.length ? title : mineWords.stock.title} note={!shed.length ? mineWords.stock.note : !a ? t.noteNone : total === null ? t.noteBare : fill(bare || short.length > costs.length ? t.notePart : t.noteCost, { total: money(total) })}><ButtonLink look="main" icon={ShieldCheck} href="/app/inputs/check">{t.check}</ButtonLink><ButtonLink icon={Camera} href="/app/inputs/documents">{t.scan}</ButtonLink></PageHead>
      <Panel id="shed" title={t.title} note={t.lead} className={s.shed} tools={farm ? undefined : <Badge tone="plain">{d.inside.supply.sample}</Badge>}>
        <ul className={s.floor}>
          {shed.map((x) => (
            <li key={x.id} data-short={x.shortG > 0 || undefined}>
              <button type="button" onClick={() => setOpen(x.id)}>
                <span className={s.stand} data-kind={x.kind} data-size={x.packG >= 40_000 ? "l" : x.packG >= 20_000 ? "m" : "s"}><Sack kind={x.kind} needG={x.needG} line={x.line} haveG={x.haveG} comingG={x.comingG} /></span>
                <strong>{x.name}</strong>
                <span>{fill(t.of, { a: weight(x.haveG, x.wet), b: weight(x.needG, x.wet) })}</span>
                {x.shortG > 0 ? <Badge tone="bad"><CircleAlert size={13} />{fill(t.short, { n: weight(x.shortG, x.wet) })}</Badge> : x.haveG < x.needG ? <Badge tone="info">{fill(t.onWay, { n: weight(x.comingG, x.wet) })}</Badge> : <Badge tone="good">{t.enough}</Badge>}
                <small>{fill(t.line, { n: weight(x.line, x.wet) })}</small>
              </button>
            </li>
          ))}
          <li className={s.new}><button type="button" onClick={() => setAdding(true)}><i aria-hidden="true"><Plus size={26} strokeWidth={1.8} /></i><strong>{t.addItem}</strong><small>{t.addNote}</small></button></li>
        </ul>
        <Legend items={[{ name: t.have, tone: "#157a4c", kind: "box" }, { name: t.coming, tone: "#9cc9b2", kind: "box" }, { name: t.missing, tone: "#cbd6d0", kind: "box" }]} />
      </Panel>
      <div className={`${kit.grid} ${s.below}`}>
        <div className={`${desk.w7} ${kit.stack}`}><ToBuy short={short} /><Checked /></div>
        <div className={`${desk.w5} ${kit.stack}`}><Ways /><Asks /></div>
      </div>
      {one && <CountSheet key={one.id} x={one} close={() => setOpen(null)} />}
      {adding && <AddSheet names={shed.map((x) => x.name.toLowerCase())} close={() => setAdding(false)} />}
    </>
  );
}
const useCheapest = (x: Shelf | undefined) => cheapest(useShops(x?.id ?? ""), x?.shortG ?? 0);

function ToBuy({ short }: { short: Shelf[] }) {
  const { d } = useI18n(), t = d.inside.supply.shed.buy;
  return <Panel id="buy" title={t.title} note={short.length ? t.lead : undefined} flush>{short.length ? <ul className={s.buy}>{short.map((x) => <BuyLine key={x.id} x={x} />)}</ul> : <Empty icon={PackageSearch} title={t.none} note={t.noneNote} />}</Panel>;
}
function BuyLine({ x }: { x: Shelf }) {
  const { d } = useI18n(), t = d.inside.supply.shed.buy;
  const best = useCheapest(x), href = `/app/inputs/quotes?product=${x.id}`;
  return (
    <li>
      <p><strong>{weight(x.shortG, x.wet)} {x.name}</strong>{best ? <small>{fill(best.c.packs === 1 ? t.pack : t.packs, { n: best.c.packs, pack: weight(best.s.packG, x.wet), shop: best.s.shop })}, {best.c.extraG > 0 ? fill(t.bring, { n: weight(best.c.extraG, x.wet) }) : t.exact}</small> : <small>{t.noShop}. {t.noShopNote}.</small>}</p>
      {best && <b>{money(best.c.total)}</b>}
      <ButtonLink href={best ? href : `${href}&add=1`}>{best ? t.compare : t.addPrice}</ButtonLink>
    </li>
  );
}

function Checked() {
  const { d } = useI18n(), t = d.inside.supply.shed.past, w = d.inside.supply.check;
  const checks = useSupply((x) => x.checks);
  return (
    <Panel id="past" title={t.title} note={checks.length ? t.lead : undefined} flush>
      {checks.length ? <List label={t.title}>{checks.slice(0, 6).map((c) => <Item key={c.id} icon={c.answer === "PASS_CHECKS" ? ShieldCheck : CircleAlert} tint={c.answer === "PASS_CHECKS" ? "green" : c.answer === "BLOCKED_RESTRICTION" || c.answer === "UNKNOWN_IDENTITY" ? "red" : "amber"} title={c.buyingG ? `${c.name}, ${weight(c.buyingG, c.wet)}` : c.name} note={(w.answers as Record<string, { short: string }>)[c.answer]?.short} end={c.total ? money(c.total) : undefined} endNote={shortDay(c.day)} href={`/app/inputs/check?past=${c.id}`} />)}</List>
        : <Empty icon={ShieldCheck} title={t.none} note={t.noneNote}><ButtonLink href="/app/inputs/check">{t.first}</ButtonLink></Empty>}
    </Panel>
  );
}

function Ways() {
  const { d } = useI18n(), t = d.inside.supply.shed.ways;
  const groups = useGroups(), mate = groups[0], now = mate?.now();
  return (
    <Panel id="ways" title={t.title} flush>
      <List label={t.title}>
        <Item icon={ReceiptText} tint="green" title={t.bills} note={t.billsNote} href="/app/inputs/documents" />
        <Item icon={Store} tint="blue" title={t.shops} note={t.shopsNote} href="/app/inputs/quotes" />
        <Item icon={Users} tint="amber" title={t.group} note={!mate || !now ? mineWords.groups.way : now.joined ? fill(t.groupIn, { n: share(now.mine, mate.g.unit, d.inside.supply.groups.units), day: shortDay(mate.g.deadline) }) : fill(t.groupOut, { day: shortDay(mate.g.deadline) })} href="/app/inputs/groups" />
      </List>
    </Panel>
  );
}
function Asks() {
  const { d } = useI18n(), t = d.inside.supply.shed.waiting;
  const asks = useWaiting();
  if (!asks.length) return null;
  return <Panel id="asks" title={t.title} flush><List label={t.title}>{asks.slice(0, 3).map((a) => <Item key={a.id} icon={ClipboardCheck} tint="amber" title={a.title.replace(/\bSample (\w)/, (_, c: string) => c.toUpperCase())} note={tidy(a.to)} end={money(Math.round(a.total * 100))} href={`/app/actions/${a.id}`} />)}</List><p className={desk.foot}><Link href="/app/actions" className={desk.more}>{t.all}<ArrowRight size={16} aria-hidden="true" /></Link></p></Panel>;
}

/** The sack fills and empties under the thumb while counting; nothing is kept until it is saved. */
function CountSheet({ x, close }: { x: Shelf; close: () => void }) {
  const { d } = useI18n(), t = d.inside.supply.shed.count;
  const today = useToday();
  const [have, setHave] = useState(x.haveG), [need, setNeed] = useState(x.needG);
  const step = x.packG >= 20_000 ? 5000 : x.line, scale = step >= 1000 ? 1000 : 1, unit = scale === 1000 ? (x.wet ? "litre" : "kg") : x.wet ? "ml" : "g";
  const save = () => {
    const undo = x.own ? keep("own", (o) => o.map((k) => (k.id === x.id ? { ...k, haveG: have, needG: need, day: today } : k))) : keep("counts", (o) => ({ ...o, [x.id]: { haveG: have, needG: need, day: today } }));
    say(fill(t.saved, { name: x.name, n: weight(have, x.wet) }), undo);
    shutSheet();
  };
  return (
    <Drawer title={fill(t.title, { name: x.name })} note={t.lead} close={close}>
      <div className={s.count}>
        <div className={s.big}><Sack still kind={x.kind} needG={need} line={x.line} haveG={have} comingG={x.comingG} /></div>
        <p className={s.now}><strong>{weight(have, x.wet)}</strong><span>{have + x.comingG >= need ? d.inside.supply.shed.enough : fill(d.inside.supply.shed.short, { n: weight(need - have - x.comingG, x.wet) })}</span></p>
        <div className={kit.form}>
          <Row label={t.have}><Stepper label={t.have} value={have / scale} step={step / scale} max={100_000} unit={unit} set={(v) => setHave(Math.round(v * scale))} /></Row>
          {x.packG > 0 && <p className={s.quick}><button type="button" onClick={() => setHave(0)}>{t.empty}</button>{[1, 2, 3].map((n) => <button key={n} type="button" aria-pressed={have === n * x.packG} onClick={() => setHave(n * x.packG)}>{x.kind === "sack" ? (n === 1 ? t.bag : fill(t.bagsN, { n })) : n === 1 ? t.onePack : fill(t.packs, { n })}</button>)}</p>}
          <Row label={t.need}><Stepper label={t.need} value={need / scale} step={step / scale} max={100_000} unit={unit} set={(v) => setNeed(Math.round(v * scale))} /></Row>
          {x.group && <p className={s.on}>{fill(t.coming, { n: weight(x.comingG, x.wet) })} <Link href={`/app/inputs/groups/${x.group}`}>{d.inside.supply.groups.see}</Link></p>}
        </div>
        <div className={kit.foot}>{x.own && <Button look="plain" onClick={() => { say(fill(t.removed, { name: x.name }), keep("own", (o) => o.filter((k) => k.id !== x.id))); shutSheet(); }}>{t.remove}</Button>}<Button look="main" big onClick={save}>{t.save}</Button></div>
      </div>
    </Drawer>
  );
}
const Row = ({ label, children }: { label: string; children: React.ReactNode }) => <div className={s.row}><span aria-hidden="true">{label}</span>{children}</div>;

function AddSheet({ names, close }: { names: string[]; close: () => void }) {
  const { d } = useI18n(), t = d.inside.supply.shed.add;
  const today = useToday();
  const [kind, setKind] = useState<Kind>("sack"), [name, setName] = useState(""), [have, setHave] = useState(""), [need, setNeed] = useState(""), [tried, setTried] = useState(false);
  const unit = kind === "can" ? "l" as const : "kg" as const, h = have.trim() === "0" ? 0 : grams(have, unit), n = grams(need, unit);
  const most = 1e8, wrong = { name: name.trim().length < 2 ? t.nameBad : names.includes(name.trim().toLowerCase()) ? t.twice : undefined, have: h === null ? t.bad : h > most ? t.over : undefined, need: n === null ? t.bad : n > most ? t.over : undefined };
  const save = (e: React.FormEvent) => {
    e.preventDefault(); setTried(true);
    if (wrong.name || wrong.have || wrong.need) return;
    const it = { id: uid("own"), name: name.trim(), kind, wet: kind === "can", haveG: h!, needG: n!, day: today };
    say(fill(t.saved, { name: it.name }), keep("own", (o) => [...o, it].slice(-40))); shutSheet();
  };
  return (
    <Drawer title={t.title} note={t.lead} close={close}>
      <form className={`${kit.form} ${s.sheet}`} onSubmit={save} noValidate>
        <Field label={t.name} hint={t.nameHint} error={tried ? wrong.name : undefined}>{(a) => <Input {...a} value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} />}</Field>
        <div className={s.row}><span aria-hidden="true">{t.kind}</span><Choice label={t.kind} on={kind} set={setKind} items={(["sack", "pouch", "seed", "can"] as const).map((id) => ({ id, label: t.kinds[id] }))} /></div>
        <Field label={t.have} error={tried ? wrong.have : undefined}>{(a) => <Input {...a} inputMode="decimal" value={have} after={unit === "l" ? "litres" : "kg"} onChange={(e) => setHave(e.target.value.slice(0, 9))} />}</Field>
        <Field label={t.need} error={tried ? wrong.need : undefined}>{(a) => <Input {...a} inputMode="decimal" value={need} after={unit === "l" ? "litres" : "kg"} onChange={(e) => setNeed(e.target.value.slice(0, 9))} />}</Field>
        <Button type="submit" look="main" big>{t.save}</Button>
      </form>
    </Drawer>
  );
}
