"use client";
/** What is waiting for my yes? The slips on the left, the chosen one on the table; its yes or no is said right under it. */
import { Banknote, ClipboardCheck, HelpCircle, Share2, ShieldCheck, Tractor, Trash2, Undo2, Users, type LucideIcon } from "lucide-react";
import Link from "@/inside/Link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToday } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";
import { useHydrated } from "@/lib/store";
import { Badge, Button, ButtonLink, desk, Empty, Ghost, Item, kit, List, Note, PageHead, Panel, say, Tabs, Tick } from "../kit";
import { fill, shortDay } from "../words";
import { useShed } from "./data";
import { money, weight } from "./say";
import { SlipPaper, saidOn } from "./SlipPaper";
import { mark, tabOf, useSlips, WAITING, type Slip, type Tab } from "./slipdata";
import { keep } from "./store";
import s from "./slip.module.css";

const ICON: Record<Slip["kind"], LucideIcon> = { buy: ClipboardCheck, ask: HelpCircle, trip: Tractor, group: Users, record: Banknote };
const tone = (x: Slip) => (x.state === "PREVIEWED" || x.state === "RECONCILIATION_REQUIRED" ? "warn" as const : x.state === "CANCELLED" || x.state === "EXPIRED" ? "plain" as const : x.state === "PARTIALLY_CONFIRMED" ? "info" as const : "good" as const);

export function Slips() {
  const ready = useHydrated(), { d } = useI18n(), t = d.inside.supply.actions;
  const all = useSlips(), of = (k: Tab) => all.filter((x) => tabOf(x.state) === k), wait = of("wait");
  const [tab, setTab] = useState<Tab>("wait"), [picked, setPicked] = useState<string | null>(null);
  usePageControl("actions", (p) => { if (p.tab === "review") setTab("wait"); if (p.tab === "progress") setTab("going"); if (p.tab === "history") setTab("done"); });
  if (!ready) return <><PageHead title={t.tabsName} /><Ghost h="32rem" /></>;
  // a slip that has just been answered stays on the table, so the stamp can be seen
  const rows = of(tab), on = all.find((x) => x.id === picked) ?? rows[0], sum = wait.reduce((a, x) => a + x.total, 0);
  return (
    <>
      <PageHead title={wait.length > 1 ? fill(t.many, { n: wait.length }) : wait.length ? t.one : t.none} note={wait.length ? fill(t.note, { sum: money(sum) }) : t.noteNone}><ButtonLink look="main" icon={ShieldCheck} href="/app/inputs/check">{t.make}</ButtonLink></PageHead>
      <div className={s.table}>
        <div>
          <div className={s.tabs}><Tabs name={t.tabsName} on={tab} set={(x) => { setTab(x); setPicked(null); }} items={(["wait", "going", "done"] as const).map((id) => ({ id, label: `${t.tabs[id]} ${of(id).length}` }))} /></div>
          <Panel id="slips" title="" flush className={s.list}>{rows.length ? <ul>{rows.map((x) => (
            <li key={x.id} data-on={on?.id === x.id || undefined}><Link href={`/app/actions/${x.id}`} aria-current={on?.id === x.id ? "true" : undefined} onClick={(e) => { if (matchMedia("(min-width: 1280px)").matches && !e.ctrlKey && !e.metaKey) { e.preventDefault(); setPicked(x.id); } }}>
              <Mini kind={x.kind} /><span><strong>{x.title}</strong><small>{x.to}</small><Badge tone={tone(x)}>{t.states[x.state]}</Badge></span>{x.total > 0 && <b>{money(x.total)}</b>}
            </Link></li>))}</ul> : <Empty icon={ClipboardCheck} title={t.empty[tab]} note={t.emptyNote}><ButtonLink href="/app/inputs/check">{t.make}</ButtonLink></Empty>}</Panel>
          <Panel id="what" title={t.what.title} className={s.under}><ol className={s.what}>{t.what.steps.map((k) => <li key={k}>{k}</li>)}</ol></Panel>
        </div>
        {on && <section className={s.view} aria-label={on.title}><OneSlip key={on.id} x={on} settle={() => setPicked(on.id)} /></section>}
      </div>
    </>
  );
}
const Mini = ({ kind }: { kind: Slip["kind"] }) => { const I = ICON[kind]; return <i className={s.mini} aria-hidden="true"><I size={17} strokeWidth={1.9} /></i>; };

/** One slip on its own page, with where it came from and what happened to it. */
export function SlipPage({ id }: { id: string }) {
  const ready = useHydrated(), { d } = useI18n(), t = d.inside.supply.actions, back = { href: "/app/actions", label: t.back };
  const x = useSlips().find((k) => k.id === id);
  if (!ready) return <><PageHead title={t.history} back={back} /><Ghost h="36rem" /></>;
  if (!x) return <><PageHead title={t.gone} back={back} /><Panel id="gone" title=""><Empty icon={ClipboardCheck} title={t.gone} note={t.goneNote}><ButtonLink href="/app/actions">{t.back}</ButtonLink></Empty></Panel></>;
  return (
    <>
      <PageHead title={x.title} note={x.total > 0 ? `${money(x.total)}. ${t.states[x.state]}.` : `${t.states[x.state]}.`} back={back} />
      <div className={kit.grid}>
        <div className={desk.w7}><OneSlip x={x} /></div>
        <div className={`${desk.w5} ${kit.stack}`}>
          <Panel id="history" title={t.history}><ol className={s.history}>{x.history.filter((h) => h.state !== "QUEUED" && h.state !== "SUBMITTING").map((h, i) => <li key={i}><strong>{t.states[h.state]}</strong><span>{shortDay(h.at.length > 10 ? new Date(Date.parse(h.at) + 19_800_000).toISOString() : h.at)}</span></li>)}</ol></Panel>
          <Panel id="source" title={t.source} flush><List label={t.source}><Item icon={ICON[x.kind]} tint="green" title={x.from.label} href={x.from.href} /></List></Panel>
        </div>
      </div>
    </>
  );
}

function OneSlip({ x, settle }: { x: Slip; settle?: () => void }) {
  const [fresh, setFresh] = useState(false), [away, setAway] = useState(false);
  return <div className={s.one}><SlipPaper x={x} fresh={fresh} away={away} /><Decide x={x} busy={away} yes={() => { settle?.(); setFresh(true); }} no={(done) => { setAway(true); setTimeout(() => { settle?.(); done(); setAway(false); }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 420); }} /></div>;
}

function Decide({ x, busy, yes, no }: { x: Slip; busy: boolean; yes: () => void; no: (done: () => void) => void }) {
  const { d } = useI18n(), t = d.inside.supply.actions, w = t.decide;
  const router = useRouter(), today = useToday(), shed = useShed();
  const [read, setRead] = useState(false), [miss, setMiss] = useState(false);
  const entry = (category: string) => `/app/money/entries/new?${new URLSearchParams({ kind: "expense", category, amount: (x.total / 100).toFixed(x.total % 100 ? 2 : 0), date: today, vendor: x.to, desc: x.buy ? `${x.buy.name}, ${weight(x.buy.g, x.buy.wet)}`.replace("\u00a0", " ") : x.item })}`;
  const share = async () => {
    const p = t.paper, text = [x.to, `${x.item}: ${fill(p.each, { n: x.qty, price: money(x.each) })}`, x.delivery > 0 ? `${p.delivery}: ${money(x.delivery)}` : "", `${p.total}: ${money(x.total)}`, x.bring, x.until ? `${p.until}: ${shortDay(x.until)}` : ""].filter(Boolean).join("\n").replaceAll("\u00a0", " ");
    if (matchMedia("(pointer: coarse)").matches && navigator.share) { try { await navigator.share({ text }); } catch { /* closed without sending */ } return; }
    try { await navigator.clipboard.writeText(text); say(w.copied); } catch { say(w.copyFail); }
  };
  const bought = () => {
    const at = shed.find((k) => k.id === x.buy!.productId), undoState = mark(x.id, "CONFIRMED");
    if (at) { const undo = at.own ? keep("own", (o) => o.map((k) => (k.id === at.id ? { ...k, haveG: k.haveG + x.buy!.g, day: today } : k))) : keep("counts", (o) => ({ ...o, [at.id]: { haveG: at.haveG + x.buy!.g, needG: at.needG, day: today } })); say(fill(w.boughtSay, { n: weight(x.buy!.g, x.buy!.wet) }), () => { undo(); undoState(); }); }
    router.push(entry("inputs"));
  };
  const refuse = () => no(() => say(w.noSay, mark(x.id, "CANCELLED")));
  const agreed = saidOn(x, ["APPROVED"]);
  if (x.state === "PREVIEWED") return x.late ? <div className={s.decide}><Note tone="warn">{w.late}</Note><div><ButtonLink big look="main" href={x.from.href}>{w.askAgain}</ButtonLink><Button big disabled={busy} onClick={refuse}>{w.no}</Button></div></div> : (
    <div className={s.decide}><h3>{w.title}</h3><Tick label={w.read} on={read} set={(v) => { setRead(v); setMiss(false); }} />{miss && <p role="alert">{w.readFirst}</p>}<div><Button big look="main" disabled={busy} onClick={() => { if (!read) return setMiss(true); yes(); say(w.yesSay, mark(x.id, "APPROVED")); }}>{w.yes}</Button><Button big disabled={busy} onClick={refuse}>{w.no}</Button></div><small>{w.noted}</small></div>);
  if (x.state === "RECONCILIATION_REQUIRED") return <div className={s.decide}><h3>{w.changed}</h3><p>{fill(w.changedNote, x.change ?? {})}</p><div><Button big look="main" disabled={busy} onClick={() => say(w.accepted, mark(x.id, "RECONCILED"))}>{fill(w.accept, { now: x.change?.now ?? "" })}</Button><Button big disabled={busy} onClick={refuse}>{w.refuse}</Button></div></div>;
  if (x.state === "CANCELLED") return <div className={s.decide}><h3>{fill(w.no2, { day: saidOn(x, ["CANCELLED"]) ?? "" })}</h3><p>{w.noNote}</p><div><Button big icon={Undo2} onClick={() => mark(x.id, x.change ? "RECONCILIATION_REQUIRED" : "PREVIEWED")}>{w.again}</Button>{x.own && <Throw x={x} />}</div></div>;
  if (x.kind === "ask") return <div className={s.decide}><h3>{fill(w.said, { day: agreed ?? "" })}</h3><p>{w.rfq}</p><div><ButtonLink big look="main" href="/app/inputs/quotes?product=prd-urea&add=1">{w.write}</ButtonLink></div></div>;
  if (x.state === "PARTIALLY_CONFIRMED") return <div className={s.decide}><h3>{t.states[x.state]}</h3><p>{w.part}</p><div><Button big look="main" onClick={() => say(w.restSay, mark(x.id, "CONFIRMED"))}>{w.rest}</Button></div></div>;
  if (WAITING.includes(x.state) || x.state === "APPROVED") return <div className={s.decide}><h3>{fill(w.said, { day: agreed ?? "" })}</h3><p>{w.saidNote}</p><div><Button big look="main" icon={Share2} onClick={() => void share()}>{w.share}</Button>{x.buy && <Button big onClick={bought}>{w.bought}</Button>}<Button big look="plain" onClick={() => say(w.tookBack, mark(x.id, "PREVIEWED"))}>{w.takeBack}</Button></div></div>;
  return <div className={s.decide}><h3>{x.buy ? w.done : w.settled}</h3><div>{x.kind === "trip" ? <ButtonLink big look="main" href={entry("transport")}>{w.cost}</ButtonLink> : <ButtonLink big href="/app/money/ledger">{w.ledger}</ButtonLink>}{x.own && <Throw x={x} />}</div></div>;
}
function Throw({ x }: { x: Slip }) {
  const { d } = useI18n(), w = d.inside.supply.actions.decide, router = useRouter();
  return <Button big look="plain" icon={Trash2} onClick={() => { say(w.thrown, keep("slips", (o) => o.filter((k) => k.id !== x.id))); router.push("/app/actions"); }}>{w.throw}</Button>;
}
