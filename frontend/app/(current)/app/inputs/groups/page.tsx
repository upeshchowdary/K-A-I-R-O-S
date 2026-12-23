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
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";

export default function GroupsPage() {
  const { GROUPS } = useCatalog();
  const { d, locale } = useI18n();
  const st = useDemo();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState(GROUPS[0]!.id);
  const [qty, setQty] = useState("2");
  const selectedGroup = GROUPS.find((g) => g.id === selectedGroupId) ?? GROUPS[0]!;

  usePageControl("inputs_groups", (patch) => {
    if (typeof patch.selectedGroupId === "string" && GROUPS.some((g) => g.id === patch.selectedGroupId)) {
      setSelectedGroupId(patch.selectedGroupId);
    }
    if (patch.openIntent === true && st.consent.groupBuying) setOpen(true);
  });

  const handleSaveIntent = () => {
    const parsedQty = Number(qty);
    if (!(parsedQty > 0)) return;
    st.setGroupMember(selectedGroupId, true, parsedQty);
    setOpen(false);
    setMsg(`${d.groups.intentSaved} — ${lt(selectedGroup.title, locale)}: ${parsedQty} ${selectedGroup.unit}`);
  };

  return (
    <>
      <PageHeader actions={
        <TactileButton variant="primary" tactical onClick={() => setOpen(true)} disabled={!st.consent.groupBuying} ariaDescribedBy={!st.consent.groupBuying ? "cons-r" : undefined}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Plus aria-hidden />{d.groups.create}</span>
        </TactileButton>
      } />
      <div className="wrap stack">
        {!st.consent.groupBuying && <Notice tone="warn" title={d.groups.consentNeeded} action={<TactileButton variant="secondary" size="sm" href="/app/more/settings">{d.more.settings.title}</TactileButton>} />}
        {msg && <p role="status" className="notice notice-ok" style={{ margin: 0 }}>{msg}</p>}
        <Reveal>
          <div className="grid-2">
            {GROUPS.map((g) => {
              const mine = st.groupMember[g.id];
              const joined = mine ? mine.joined : true;
              const myQty = joined ? (mine ? mine.qtyKg : g.myQty) : 0;
              const total = myQty + g.others.reduce((a, b) => a + b, 0);
              const ok = total >= g.minOrder;
              return (
                <article key={g.id} className="surface surface-pad stack">
                  <div><h2 className="sh-t"><Link className="task-link" href={`/app/inputs/groups/${g.id}`}>{lt(g.title, locale)}</Link></h2>
                    <p className="meta" style={{ margin: "4px 0 0" }}>{lt(g.cluster, locale)} · {d.groups.deadline} <span className="num">{formatShort(g.deadline, locale)}</span></p></div>
                  <div className="meter" role="img" aria-label={`${d.groups.groupQty}: ${total} / ${g.minOrder} ${g.unit}`}>
                    <span style={{ width: `${Math.min(100, (total / Math.max(g.minOrder, total)) * 100)}%` }} data-ok={ok || undefined} />
                    <i style={{ left: `${(g.minOrder / Math.max(g.minOrder, total)) * 100}%` }} aria-hidden />
                  </div>
                  <dl className="mini-dl"><dt>{d.groups.myIntent}</dt><dd className="num">{myQty} {g.unit}</dd><dt>{d.groups.groupQty}</dt><dd className="num">{total} {g.unit} · {d.groups.minOrder} {g.minOrder}</dd><dt>{d.groups.members}</dt><dd className="num">{fmt(d.groups.membersPrivacy, { n: g.others.length + (joined ? 1 : 0) })}</dd></dl>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{ok ? <Status tone="ok">{d.groups.feasible}</Status> : <Status tone="warn">{fmt(d.groups.infeasible, { qty: total, min: g.minOrder })}</Status>}</div>
                  <div><TactileButton variant="secondary" size="sm" href={`/app/inputs/groups/${g.id}`}>{d.groups.open}</TactileButton></div>
                </article>
              );
            })}
          </div>
        </Reveal>
      </div>
      <Dialog open={open} onOpenChange={setOpen} variant="sheet" title={d.groups.create} description={d.groups.privacyBody}
        footer={<><TactileButton variant="secondary" onClick={() => setOpen(false)}>{d.common.cancel}</TactileButton>
          <TactileButton variant="primary" tactical disabled={!(Number(qty) > 0)} onClick={handleSaveIntent}>{d.groups.saveIntent}</TactileButton></>}>
        <div className="stack">
          <label className="fld"><span className="label">{d.groups.product}</span>
            <select className="select" value={selectedGroupId} onChange={(e) => setSelectedGroupId(e.target.value)}>
              {GROUPS.map((g) => <option key={g.id} value={g.id}>{lt(g.title, locale)}</option>)}
            </select>
          </label>
          <label className="fld"><span className="label">{d.groups.qty} ({selectedGroup.unit})</span><input className="input num" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, "").slice(0, 4))} /></label>
          <p className="meta">{d.groups.approvalViaActions}</p>
        </div>
      </Dialog>
    </>
  );
}
