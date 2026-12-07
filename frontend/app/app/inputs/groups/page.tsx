"use client";
import Link from "next/link";
import { useState } from "react";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n, fmt } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatShort } from "@/lib/format";
import { Dialog } from "@/components/ui/Dialog";
import { Notice, Status } from "@/components/ui/primitives";

export default function GroupsPage() {
  const { GROUPS } = useCatalog();
  const { d, locale } = useI18n();
  const st = useDemo();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [qty, setQty] = useState("1");
  return (
    <>
      <PageHeader actions={<button type="button" className="btn btn-primary" onClick={() => setOpen(true)} disabled={!st.consent.groupBuying} aria-describedby={!st.consent.groupBuying ? "cons-r" : undefined}><Plus aria-hidden />{d.groups.create}</button>} />
      <div className="wrap stack">
        {!st.consent.groupBuying && <Notice tone="warn" title={d.groups.consentNeeded} action={<Link id="cons-r" className="btn btn-secondary btn-sm" href="/app/more/settings">{d.more.settings.title}</Link>} />}
        {msg && <p role="status" className="notice notice-ok" style={{ margin: 0 }}>{msg}</p>}
        <div className="grid-2">
          {GROUPS.map((g) => {
            const mine = st.groupMember[g.id];
            const joined = mine ? mine.joined : true;
            const myQty = joined ? (mine?.qtyKg && g.unit === "kg" ? mine.qtyKg : g.myQty) : 0;
            const total = myQty + g.others.reduce((a, b) => a + b, 0);
            const ok = total >= g.minOrder;
            return (
              <article key={g.id} className="surface surface-pad stack">
                <div><h2 className="sh-t"><Link className="task-link" href={`/app/inputs/groups/${g.id}`}>{lt(g.title, locale)}</Link></h2>
                  <p className="meta" style={{ margin: "4px 0 0" }}>{lt(g.cluster, locale)} · {d.groups.deadline} {formatShort(g.deadline, locale)}</p></div>
                <div className="meter" role="img" aria-label={`${d.groups.groupQty}: ${total} / ${g.minOrder} ${g.unit}`}>
                  <span style={{ width: `${Math.min(100, (total / Math.max(g.minOrder, total)) * 100)}%` }} data-ok={ok || undefined} />
                  <i style={{ left: `${(g.minOrder / Math.max(g.minOrder, total)) * 100}%` }} aria-hidden />
                </div>
                <dl className="mini-dl"><dt>{d.groups.myIntent}</dt><dd>{myQty} {g.unit}</dd><dt>{d.groups.groupQty}</dt><dd>{total} {g.unit} · {d.groups.minOrder} {g.minOrder}</dd><dt>{d.groups.members}</dt><dd>{fmt(d.groups.membersPrivacy, { n: g.others.length + (joined ? 1 : 0) })}</dd></dl>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{ok ? <Status tone="ok">{d.groups.feasible}</Status> : <Status tone="warn">{fmt(d.groups.infeasible, { qty: total, min: g.minOrder })}</Status>}</div>
                <Link className="btn btn-secondary btn-sm" href={`/app/inputs/groups/${g.id}`}>{d.groups.open}</Link>
              </article>
            );
          })}
        </div>
      </div>
      <Dialog open={open} onOpenChange={setOpen} variant="sheet" title={d.groups.create} description={d.groups.privacyBody}
        footer={<><button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>{d.common.cancel}</button><button type="button" className="btn btn-primary" disabled={!(Number(qty) > 0)} onClick={() => { setOpen(false); setMsg(d.groups.intentSaved); }}>{d.groups.saveIntent}</button></>}>
        <div className="stack">
          <label className="fld"><span className="label">{d.groups.product}</span><select className="select">{GROUPS.map((g) => <option key={g.id}>{lt(g.title, locale)}</option>)}</select></label>
          <label className="fld"><span className="label">{d.groups.qty}</span><input className="input num" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, "").slice(0, 4))} /></label>
          <p className="meta">{d.groups.approvalViaActions}</p>
        </div>
      </Dialog>
    </>
  );
}
