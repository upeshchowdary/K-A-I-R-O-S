"use client";
/** Is it cheaper together? Each group is a lorry being loaded: my sacks, the neighbours', and what is still missing before it can go. */
import { Lock, LockOpen, PackagePlus, Truck } from "lucide-react";
import { useState } from "react";
import { useDemo } from "@/grain/app/data";
import { usePageControl } from "@/lib/assistant/store";
import { own as mineWords } from "@/lib/i18n/own";
import { useI18n } from "@/lib/i18n";
import { useHydrated } from "@/lib/store";
import { Badge, Button, ButtonLink, Choice, desk, Drawer, Facts, Ghost, kit, Legend, PageHead, Panel, say, Stepper, Switch } from "../kit";
import { fill, shortDay } from "../words";
import { groupNow, setShare, useGroups } from "./data";
import { Lorry, perSack } from "./Lorry";
import { money, share, shutSheet, tidy } from "./say";
import s from "./groups.module.css";

type Entry = ReturnType<typeof useGroups>[number];
type Now = ReturnType<typeof groupNow>;
/** Ready to go, how much is missing, or covered. */
export function GroupState({ now, unit }: { now: Now; unit: "bag" | "kg" }) {
  const { d } = useI18n(), t = d.inside.supply.groups;
  if (now.total === null) return <Badge tone="plain"><Lock size={12} aria-hidden="true" />{t.lorry.hidden}</Badge>;
  return now.ready ? <Badge tone="good">{t.lorry.ready}</Badge> : <Badge tone="warn">{now.total < now.least ? fill(t.lorry.missing, { n: share(now.least - now.total, unit, t.units) }) : t.lorry.over}</Badge>;
}
export function LorryKey({ now, unit }: { now: Now; unit: "bag" | "kg" }) {
  const { d } = useI18n(), t = d.inside.supply.groups, w = t.lorry;
  return <Legend items={[...(now.mine ? [{ name: w.mine, tone: "#157a4c", kind: "box" as const }] : []), ...(now.total === null ? [{ name: w.covered, tone: "#2f6fde", kind: "box" as const }] : [{ name: w.others, tone: "#a5cdb8", kind: "box" as const }, ...(now.total < now.least ? [{ name: w.gap, tone: "#cbd6d0", kind: "box" as const }] : [])])]}>{fill(w.each, { n: share(perSack(unit), unit, t.units) })}</Legend>;
}

export function Groups() {
  const ready = useHydrated(), { d } = useI18n(), t = d.inside.supply.groups;
  const all = useGroups(), sharing = useDemo((x) => x.consent.groupBuying);
  const [asking, setAsking] = useState<string | null>(null);
  usePageControl("inputs_groups", (p) => { const id = typeof p.selectedGroupId === "string" && all.some((x) => x.g.id === p.selectedGroupId) ? p.selectedGroupId : null; if ((p.openIntent === true || id) && all.length) setAsking(id ?? all[0]!.g.id); });
  const back = { href: "/app/inputs", label: d.inside.supply.back };
  if (!ready) return <><PageHead title={t.titleOut} back={back} /><Ghost h="30rem" /></>;
  if (!all.length) return <><PageHead title={mineWords.groups.title} note={mineWords.groups.note} back={back} /><Panel id="how" title={t.how.title}><ol className={s.how}>{t.how.steps.map((x) => <li key={x}>{x}</li>)}</ol></Panel></>;
  const best = all.map((x) => ({ x, now: x.now() })).find((x) => x.now.cost !== null && x.now.joined);
  const turn = (on: boolean) => { const st = useDemo.getState(), old = st.consent; st.set("consent", { ...old, groupBuying: on }); say(on ? t.share.turnedOn : t.share.turnedOff, () => useDemo.getState().set("consent", old)); };
  return (
    <>
      <PageHead title={best ? fill(t.title, { n: share(best.now.mine, best.x.g.unit, t.units), total: money(best.now.cost!) }) : t.titleOut} note={best ? fill(t.note, { share: money(best.now.share!), all: money(best.now.offer.delivery), day: shortDay(best.x.g.deadline) }) : t.noteOut} back={back}><Button look="main" icon={PackagePlus} onClick={() => setAsking(all.find((x) => !x.now().joined)?.g.id ?? all[0]!.g.id)}>{t.say}</Button></PageHead>
      <div className={s.two}>{all.map((x) => <One key={x.g.id} x={x} ask={() => setAsking(x.g.id)} />)}</div>
      <div className={`${kit.grid} ${s.under}`}>
        <Panel id="share" title={t.share.title} className={desk.w5}><Switch label={t.share.on} note={t.share.note} on={sharing} set={turn} /><p className={s.quiet}>{t.share.off}</p></Panel>
        <Panel id="how" title={t.how.title} className={desk.w7}><ol className={s.how}>{t.how.steps.map((x) => <li key={x}>{x}</li>)}</ol></Panel>
      </div>
      {asking && <Ask first={asking} all={all} close={() => setAsking(null)} />}
    </>
  );
}

function One({ x: { g, now: at }, ask }: { x: Entry; ask: () => void }) {
  const { d } = useI18n(), t = d.inside.supply.groups, now = at(), u = g.unit;
  return (
    <Panel id={g.id} title={t.names[g.id] ?? g.title.en} note={now.total === null ? fill(t.cluster, { place: tidy(g.cluster.en).replace(/ cluster.*$/i, "") }) : fill(t.lorry.load, { a: share(now.total, u, t.units), b: share(now.least, u, t.units) })} tools={<GroupState now={now} unit={u} />}>
      <div className={s.scene}><Lorry now={now} unit={u} /></div>
      <LorryKey now={now} unit={u} />
      <Facts rows={[[t.yours, now.joined ? share(now.mine, u, t.units) : t.none], [t.one.total, now.cost !== null ? money(now.cost) : now.joined ? fill(t.one.goodsOnly, { sum: money(now.goods) }) : "–"], [t.who, now.open ? fill(t.farmers, { n: now.farmers }) : t.few], [t.close, shortDay(g.deadline)]]} />
      <div className={s.acts}>{!now.joined && <Button big look="main" icon={PackagePlus} onClick={ask}>{t.join}</Button>}<ButtonLink big icon={Truck} href={`/app/inputs/groups/${g.id}`}>{t.open}</ButtonLink></div>
    </Panel>
  );
}

function Ask({ first, all, close }: { first: string; all: Entry[]; close: () => void }) {
  const { d } = useI18n(), t = d.inside.supply.groups, w = t.form;
  const sharing = useDemo((x) => x.consent.groupBuying);
  const [id, setId] = useState(first), one = all.find((x) => x.g.id === id)!, g = one.g, now = one.now(), step = perSack(g.unit);
  const [amount, setAmount] = useState<Record<string, number>>({}), n = amount[id] ?? (now.mine || now.said || step);
  const seen = groupNow(g, { joined: true, qtyKg: n }, true);
  const save = () => {
    const old = useDemo.getState().consent;
    if (!sharing) useDemo.getState().set("consent", { ...old, groupBuying: true });
    const undo = setShare(g.id, true, n);
    say(fill(w.saved, { n: share(n, g.unit, t.units) }), () => { undo(); useDemo.getState().set("consent", old); }); shutSheet();
  };
  return (
    <Drawer title={w.title} note={fill(t.closes, { day: shortDay(g.deadline) })} close={close}>
      <div className={`${kit.form} ${s.ask}`}>
        <div className={s.scene}><Lorry now={seen} unit={g.unit} /></div>
        <Choice wide label={w.which} on={id} set={setId} items={all.map((x) => ({ id: x.g.id, label: t.names[x.g.id] ?? x.g.title.en }))} />
        <Stepper label={w.amount} value={n} min={step} max={g.unit === "bag" ? 40 : 200} step={step} unit={g.unit === "kg" ? "kg" : n === 1 ? t.one.bag : t.one.bags} set={(v) => setAmount((o) => ({ ...o, [id]: v }))} />
        <Facts rows={[[fill(t.one.goods, { n: share(n, g.unit, t.units), price: money(seen.offer.unitPrice) }), money(seen.goods)], [fill(t.one.delivery, { all: money(seen.offer.delivery) }), seen.share === null ? t.one.later : money(seen.share)]]} />
        {!sharing && <p className={s.lock}><LockOpen size={18} aria-hidden="true" />{w.needsShare}</p>}
        <Button look="main" big onClick={save}>{w.save}</Button>
      </div>
    </Drawer>
  );
}
