"use client";
import Link from "next/link";
import { notFound, useParams } from "next/navigation";
import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { useDemo, useHydrated } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatShort, formatMoney, type Paise } from "@/lib/format";
import { Dialog } from "@/components/ui/Dialog";
import { Money, Notice, Status, SectionHead, DisabledReason } from "@/components/ui/primitives";

export default function GroupDetail() {
  const { GROUPS } = useCatalog();
  const { id } = useParams<{ id: string }>();
  if (!GROUPS.some((g) => g.id === id)) notFound();
  return <View id={id} />;
}

function View({ id }: { id: string }) {
  const { GROUPS, allocate } = useCatalog();
  const { d, locale } = useI18n();
  const hydrated = useHydrated();
  const st = useDemo();
  const g = GROUPS.find((x) => x.id === id)!;
  const mine = st.groupMember[g.id] ?? { joined: true, qtyKg: g.myQty, revision: g.revision };
  const myQty = mine.joined ? g.myQty : 0;
  const [offerIdx, setOfferIdx] = useState(0);
  const [wd, setWd] = useState(false);
  const [split, setSplit] = useState(false);
  const [msg, setMsg] = useState("");
  const o = g.offers[offerIdx]!;
  const shares = [myQty, ...g.others];
  const groupQty = shares.reduce((a, b) => a + b, 0);
  const feasible = groupQty >= Math.max(g.minOrder, o.minQty) && groupQty <= o.stock;
  const deliv = allocate(o.delivery, shares);
  const myTotal = (o.unitPrice * myQty + deliv[0]!) as Paise;
  const rev = mine.revision;
  const setMine = (joined: boolean) => st.set("groupMember", { ...st.groupMember, [g.id]: { joined, qtyKg: g.myQty, revision: rev + 1 } });
  if (!hydrated) return <><PageHeader /><div className="wrap"><p className="meta">{d.common.loading}</p></div></>;

  return (
    <>
      <PageHeader title={lt(g.title, locale)} intro={`${lt(g.cluster, locale)} · ${d.groups.deadline} ${formatShort(g.deadline, locale)} · ${fmt(d.groups.revision, { rev })}`}
        actions={mine.joined ? <a className="btn btn-primary" href="#mine">{d.groups.reviewMine}</a> : <button type="button" className="btn btn-primary" onClick={() => { setMine(true); setMsg(""); }}>{fmt(d.groups.rejoin, { qty: `${g.myQty} ${g.unit}` })}</button>} />
      <div className="wrap stack">
        {msg && <p role="status" className="notice notice-info" style={{ margin: 0 }}>{msg}</p>}
        {!feasible && <Notice tone="warn" title={fmt(d.groups.infeasible, { qty: groupQty, min: Math.max(g.minOrder, o.minQty) })}>{rev > g.revision && fmt(d.groups.previewInvalid, { rev })}</Notice>}
        <div className="grid-main">
          <section id="mine" className="surface surface-pad focal-soft stack" aria-labelledby="mine-h">
            <SectionHead id="mine-h" title={d.groups.myAllocation} />
            {mine.joined ? (<>
              <p className="kpi" style={{ fontSize: 38 }}><Money value={myTotal} exact /></p>
              <dl className="kv">
                <dt>{d.groups.myIntent}</dt><dd>{myQty} {g.unit}</dd>
                <dt>{d.groups.goods}</dt><dd><Money value={(o.unitPrice * myQty) as Paise} exact /> <span className="meta">({formatMoney(o.unitPrice, locale, { exact: true })} × {myQty})</span></dd>
                <dt>{d.groups.deliveryShare}</dt><dd><Money value={deliv[0]} exact /></dd>
                <dt>{d.groups.perUnit}</dt><dd><Money value={myQty ? (Math.round(myTotal / myQty) as Paise) : null} exact /></dd>
              </dl>
              <div className="form-actions">
                {feasible ? <Link className="btn btn-primary" href="/app/actions/act-group-allocation">{d.groups.rfqPreview}</Link>
                  : <><button type="button" className="btn btn-primary" aria-disabled="true" aria-describedby="rfq-r">{d.groups.rfqPreview}</button><DisabledReason id="rfq-r">{fmt(d.groups.infeasible, { qty: groupQty, min: Math.max(g.minOrder, o.minQty) })}</DisabledReason></>}
                <button type="button" className="btn btn-quiet" onClick={() => setSplit(true)}>{d.groups.costSplit}</button>
                <button type="button" className="btn btn-quiet" onClick={() => setWd(true)}>{d.groups.withdraw}</button>
              </div>
              <p className="meta">{d.groups.approvalViaActions}</p>
            </>) : <Notice tone="info" title={fmt(d.groups.withdrawn, { rev })} />}
          </section>
          <section className="surface surface-pad stack">
            <SectionHead title={d.groups.groupQty} />
            <div className="meter" role="img" aria-label={`${groupQty} / ${g.minOrder}`}><span style={{ width: `${Math.min(100, (groupQty / Math.max(g.minOrder, groupQty)) * 100)}%` }} data-ok={feasible || undefined} /><i style={{ left: `${(g.minOrder / Math.max(g.minOrder, groupQty)) * 100}%` }} aria-hidden /></div>
            <dl className="mini-dl"><dt>{d.groups.groupQty}</dt><dd>{groupQty} {g.unit}</dd><dt>{d.groups.minOrder}</dt><dd>{Math.max(g.minOrder, o.minQty)} {g.unit}</dd><dt>{d.groups.members}</dt><dd>{fmt(d.groups.membersPrivacy, { n: g.others.length + (mine.joined ? 1 : 0) })}</dd></dl>
            <h3 className="label">{d.groups.privacy}</h3><p className="meta" style={{ margin: 0 }}>{d.groups.privacyBody}</p>
          </section>
        </div>
        <section className="surface" style={{ overflowX: "auto" }}>
          <div style={{ padding: "18px 20px 0" }}><SectionHead title={d.groups.compareOffers} /></div>
          <table className="table">
            <thead><tr><th scope="col">{d.inputs.quotes.seller}</th><th scope="col" className="r">{d.inputs.quotes.pack}</th><th scope="col" className="r">{d.markets.harvest.transport}</th><th scope="col" className="r">{d.groups.minQty}</th><th scope="col" className="r">{d.groups.stock}</th><th scope="col">{d.groups.expires}</th><th scope="col">{d.groups.terms}</th><th scope="col" /></tr></thead>
            <tbody>{g.offers.map((x, i) => <tr key={x.id} data-chosen={i === offerIdx || undefined}><th scope="row">{lt(x.seller, locale)}</th><td className="r"><Money value={x.unitPrice} exact /> / {g.unit}</td><td className="r"><Money value={x.delivery} /></td><td className="r">{x.minQty}</td><td className="r">{x.stock}</td><td>{formatShort(x.expires, locale)}</td><td className="meta">{lt(x.terms, locale)}</td>
              <td><button type="button" className="btn btn-secondary btn-sm" aria-pressed={i === offerIdx} onClick={() => setOfferIdx(i)}>{i === offerIdx ? d.inputs.quotes.selected : d.inputs.quotes.selectOffer}</button></td></tr>)}</tbody>
          </table>
        </section>
      </div>
      <Dialog open={wd} onOpenChange={setWd} size="sm" title={d.groups.withdrawTitle} description={fmt(d.groups.withdrawBody, { qty: `${myQty} ${g.unit}` })}
        footer={<><button type="button" className="btn btn-secondary" onClick={() => setWd(false)}>{d.common.cancel}</button><button type="button" className="btn btn-danger" onClick={() => { setMine(false); setWd(false); setMsg(fmt(d.groups.withdrawn, { rev: rev + 1 })); }}>{d.groups.withdrawConfirm}</button></>} />
      <Dialog open={split} onOpenChange={setSplit} variant="sheet" title={d.groups.costSplit} description={d.groups.splitNote}>
        <table className="table"><thead><tr><th scope="col">{d.groups.members}</th><th scope="col" className="r">{d.groups.qty}</th><th scope="col" className="r">{d.groups.deliveryShare}</th></tr></thead>
          <tbody>{shares.map((q, i) => <tr key={i}><th scope="row">{i === 0 ? d.ask.you : `#${i + 1}`}</th><td className="r">{q} {g.unit}</td><td className="r"><Money value={deliv[i]} exact /></td></tr>)}</tbody>
          <tfoot><tr><th scope="row">{d.money.ledger.all}</th><td className="r">{groupQty}</td><td className="r"><Money value={deliv.reduce((a, b) => a + b, 0) as Paise} exact /></td></tr></tfoot></table>
      </Dialog>
    </>
  );
}
