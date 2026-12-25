"use client";
/** What does my share cost, and will the lorry come? My share changes on the lorry itself; the cost follows. */
import { ClipboardCheck, DoorOpen, FileWarning, PackagePlus } from "lucide-react";
import { notFound, useRouter } from "next/navigation";
import { useState } from "react";
import { useToday } from "@/grain/app/now";
import { ACTIONS } from "@/lib/demo/decide";
import { useI18n } from "@/lib/i18n";
import { useDemo, useHydrated } from "@/lib/store";
import { Badge, Button, desk, Ghost, Item, kit, Lined, List, Note, PageHead, Panel, say, Stepper } from "../kit";
import { fill, shortDay } from "../words";
import { GROUP_BAG_G, groupNow, setShare, useGroups, useMovedWords, useShed } from "./data";
import { GroupState, LorryKey } from "./Groups";
import { Lorry, perSack } from "./Lorry";
import { money, share, tidy, weight } from "./say";
import { keep, uid } from "./store";
import s from "./groups.module.css";

export function Group({ id }: { id: string }) {
  const ready = useHydrated(), { d } = useI18n(), t = d.inside.supply.groups, one = useGroups().find((x) => x.g.id === id);
  if (!one) notFound();
  if (!ready) return <><PageHead title={t.names[id] ?? ""} back={{ href: "/app/inputs/groups", label: t.back }} /><Ghost h="30rem" /></>;
  return <View one={one} />;
}

function View({ one: { g, sharing, now: at } }: { one: ReturnType<typeof useGroups>[number] }) {
  const { d } = useI18n(), t = d.inside.supply.groups, w = t.one, u = g.unit, step = perSack(u);
  const router = useRouter(), today = useToday(), moved = useMovedWords();
  const shed = useShed().find((x) => x.id === g.productId), states = useDemo((x) => x.actions);
  const [offer, setOffer] = useState(0), [draft, setDraft] = useState<number | null>(null);
  const kept = at(offer), n = draft ?? (kept.mine || kept.said || step), changed = kept.joined && n !== kept.mine;
  // the lorry and the sums follow the stepper; nothing is kept until it is saved
  const now = kept.joined ? groupNow(g, { joined: true, qtyKg: n }, sharing, offer) : kept, o = now.offer, unit = u === "kg" ? w.kg : w.bag, amount = share(now.mine, u, t.units);
  const each = now.cost !== null && now.mine ? Math.round(now.cost / now.mine) : null;
  const slips = ACTIONS.filter((a) => a.origin.href.endsWith(g.id));
  const title = !now.joined ? w.out : fill(w.title, { n: amount, total: money(now.cost ?? now.goods) });
  const note = !now.joined ? fill(w.outNote, { day: shortDay(g.deadline) }) : each !== null ? fill(w.kilo, { each: money(each), unit, day: shortDay(g.deadline) }) : fill(w.part, { each: money(o.unitPrice), unit });
  const line = [500, 1000, 2000, 5000, 10_000].find((k) => o.delivery / k <= 60) ?? 20_000;
  const slip = () => {
    const id = uid("slip"), packG = u === "bag" ? GROUP_BAG_G : 1000;
    keep("slips", (x) => [{ id, day: today, from: "group" as const, href: `/app/inputs/groups/${g.id}`, productId: g.productId, name: d.inside.supply.names[g.productId] ?? g.title.en, wet: false, shop: tidy(o.seller.en), packG, packs: now.mine, goods: now.goods, delivery: now.share!, until: o.expires, credit: false, terms: moved(o.terms.en), open: [] }, ...x].slice(0, 40));
    say(d.inside.supply.check.slipMade); router.push(`/app/actions/${id}`);
  };
  const join = () => { const st = useDemo.getState(), old = st.consent; if (!old.groupBuying) st.set("consent", { ...old, groupBuying: true }); const undo = setShare(g.id, true, n); setDraft(null); say(fill(w.joined, { n: share(n, u, t.units) }), () => { undo(); useDemo.getState().set("consent", old); }); };
  return (
    <>
      <PageHead title={title} note={note} back={{ href: "/app/inputs/groups", label: t.back }}>{now.joined && now.ready && !changed && <Button look="main" icon={ClipboardCheck} onClick={slip}>{w.slip}</Button>}</PageHead>
      <Panel id="lorry" title={t.names[g.id] ?? g.title.en} note={now.total === null ? now.mine ? fill(t.lorry.loadHidden, { n: amount }) : t.lorry.loadOut : fill(t.lorry.load, { a: share(now.total, u, t.units), b: share(now.least, u, t.units) })} tools={<GroupState now={now} unit={u} />}>
        <div className={s.wide}>
          <div className={s.scene}><Lorry now={now} unit={u} /><LorryKey now={now} unit={u} /></div>
          <div className={s.side}>
            <strong>{w.amount}</strong>
            <Stepper label={w.amount} value={n} min={step} max={u === "bag" ? 40 : 200} step={step} unit={u === "kg" ? "kg" : n === 1 ? w.bag : w.bags} set={setDraft} />
            {!now.joined ? <Button big look="main" icon={PackagePlus} onClick={join}>{fill(w.join, { n: share(n, u, t.units) })}</Button>
              : <Button big look={changed ? "main" : "soft"} disabled={!changed} onClick={() => { say(fill(w.kept, { n: share(n, u, t.units) }), setShare(g.id, true, n)); setDraft(null); }}>{fill(w.save, { n: share(n, u, t.units) })}</Button>}
            {now.joined && <Button look="plain" icon={DoorOpen} onClick={() => { const undo = setShare(g.id, false, kept.mine); setDraft(null); say(w.left, undo); }}>{w.leave}</Button>}
            {!now.joined && !sharing && <small>{t.form.needsShare}</small>}
          </div>
        </div>
        {!now.joined && shed && shed.shortG > 0 && <div className={s.warn}><Note tone="warn" icon={FileWarning}>{fill(w.shortNow, { n: weight(shed.shortG), name: shed.name })}</Note></div>}
      </Panel>
      <div className={`${kit.grid} ${s.under}`}>
        <div className={`${desk.w7} ${kit.stack}`}>
          <Panel id="split" title={w.split} note={!now.joined ? undefined : now.share === null ? w.splitHidden : fill(w.splitNote, { a: amount, b: share(now.total!, u, t.units) })}>
            {now.joined ? <>
              {now.share !== null && o.delivery > 0 && <div className={s.split}><Lined size="l" n={o.delivery / line} fills={[{ from: 0, to: now.share / line, tone: "#d9820f" }, { from: now.share / line, to: o.delivery / line, tone: "#f3d3a4" }]} /><p><span>{w.youPay} {money(now.share)}</span><span>{w.rest} {money(o.delivery - now.share)}</span></p></div>}
              <dl className={desk.sum}><div><dt>{fill(w.goods, { n: amount, price: money(o.unitPrice) })}</dt><dd>{money(now.goods)}</dd></div><div><dt>{fill(w.delivery, { all: money(o.delivery) })}</dt><dd>{now.share === null ? w.later : money(now.share)}</dd></div><div data-total=""><dt>{w.total}</dt><dd>{now.cost === null ? fill(w.goodsOnly, { sum: money(now.goods) }) : money(now.cost)}</dd></div></dl>
            </> : <p className={s.quiet}>{w.splitNone}</p>}
          </Panel>
          {slips.length > 0 && <Panel id="slips" title={w.slips} flush><List label={w.slips}>{slips.map((a) => <Item key={a.id} icon={ClipboardCheck} tint="amber" title={moved(a.title.en)} note={d.inside.supply.actions.states[states[a.id]?.state ?? a.initial]} href={`/app/actions/${a.id}`} />)}</List></Panel>}
        </div>
        <Panel id="offers" title={w.offers} note={g.offers.length > 1 ? w.offersNote : undefined} className={desk.w5} flush tools={<Badge tone="plain">{d.inside.supply.sample}</Badge>}>
          <ul className={s.offers}>{g.offers.map((x, i) => { const seen = groupNow(g, { joined: now.joined, qtyKg: n }, sharing, i), few = seen.total !== null && seen.total < x.minQty; return (
            <li key={x.id}><button type="button" aria-pressed={i === offer} onClick={() => setOffer(i)}>
              <span><strong>{tidy(x.seller.en)}</strong><small>{fill(w.offer, { price: money(x.unitPrice), unit })}, {x.delivery ? fill(w.carry, { sum: money(x.delivery) }) : w.free.toLowerCase()}</small><small>{fill(w.least, { n: share(x.minQty, u, t.units) })}, {fill(w.stock, { n: share(x.stock, u, t.units) })}, {fill(w.until, { day: shortDay(x.expires) })}</small></span>
              {few ? <Badge tone="warn">{fill(w.tooFew, { n: x.minQty, m: seen.total! })}</Badge> : <i aria-hidden="true" />}
            </button>{i === offer && <p>{moved(x.terms.en)}</p>}</li>); })}</ul>
        </Panel>
      </div>
    </>
  );
}
