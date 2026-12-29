"use client";
/** Every comparison the farmer has made, each with its ways as short rows of lines, so the safest can be seen without opening it. */
import { Calculator, ChevronRight, Copy, Plus, Trash2 } from "lucide-react";
import Link from "@/inside/Link";
import { useState } from "react";
import { useHydrated } from "@/grain/app/data";
import type { ScenarioOption } from "@/lib/demo/decide";
import { usePageControl } from "@/lib/assistant/store";
import { Badge, Button, ButtonLink, Empty, Ghost, Lined, PageHead, Panel, say, Tabs } from "../kit";
import { fill, rupee, shortDay } from "../words";
import { removePlan, useChosen, usePlans, type Saved } from "./plan-data";
import { ruler, safest } from "./plans";
import { useSay } from "./words";
import s from "./plans.module.css";

type Filter = "all" | "current" | "expired";
export function PlanList() {
  const { t } = useSay();
  const o = t.plans;
  const ready = useHydrated();
  const all = usePlans();
  const [show, setShow] = useState<Filter>("all");
  usePageControl("scenarios", (p) => { if (p.filter === "all" || p.filter === "current" || p.filter === "expired") setShow(p.filter); });
  const rows = all.filter((x) => show === "all" || (show === "expired") === x.old);
  const add = <ButtonLink look="main" icon={Plus} href="/app/farm/scenarios/new">{o.add}</ButtonLink>;
  return (
    <>
      <PageHead title={o.title} note={o.note}>{add}</PageHead>
      {!ready ? <Ghost h="24rem" /> : !all.length ? <Panel id="plans-none" title={o.title}><Empty icon={Calculator} title={o.empty} note={o.emptyNote}>{add}</Empty></Panel> : <>
        <div className={s.filter}><Tabs name={o.filter} on={show} set={setShow} items={(["all", "current", "expired"] as const).map((id) => ({ id, label: o.tabs[id] }))} /></div>
        {rows.length ? <ul className={s.saved}>{rows.map((x) => <Card key={x.id} x={x} />)}</ul> : <Panel id="plans-none" title={o.tabs[show]}><Empty icon={Calculator} title={o.none}><Button onClick={() => setShow("all")}>{o.tabs.all}</Button></Empty></Panel>}</>}
    </>
  );
}

/** The ways as short rows of lines: full while the money is sure, pale where it needs a good year, amber where it is lost. */
export function Lanes({ options }: { options: ScenarioOption[] }) {
  const { t } = useSay();
  const r = ruler(options), at = (p: number) => p / 100 / r.unit + r.down;
  return <span className={s.rows}>{options.map((y) => <span key={y.id} data-off={!y.feasible || undefined}><span>{t.plans.ways[y.id]?.short ?? y.label.en}</span><Lined n={r.lines} size="s" fills={[{ from: at(Math.min(0, y.margin.p10)), to: at(0), tone: "#d9820f" }, { from: at(0), to: at(Math.max(0, y.margin.p10)), tone: y.feasible ? "#157a4c" : "#9fb0a7" }, { from: at(Math.max(0, y.margin.p10)), to: at(Math.max(0, y.margin.p90)), tone: y.feasible ? "#a3d3b8" : "#cfd9d4" }]} /><b>{rupee(y.margin.p50 / 100)}</b></span>)}</span>;
}

function Card({ x }: { x: Saved }) {
  const { t } = useSay();
  const o = t.plans;
  const [chosen] = useChosen();
  const best = safest(x.options), mine = x.options.find((y) => y.id === chosen[x.id]), r = ruler(x.options), short = (id: string) => o.ways[id]?.short ?? x.options.find((y) => y.id === id)!.label.en;
  return (
    <li className={s.card}>
      <Link href={`/app/farm/scenarios/${x.id}`}>
        <span className={s.cardHead}><strong>{x.title.en}</strong><small>{x.fields.map((f) => f.name.en).join(", ")}</small></span>
        <span className={s.badges}>{x.old ? <Badge tone="warn">{fill(o.old, { day: shortDay(x.expires) })}</Badge> : <Badge tone="plain">{fill(o.until, { day: shortDay(x.expires) })}</Badge>}{mine ? <Badge tone="good">{fill(o.chosen, { plan: short(mine.id).toLowerCase() })}</Badge> : best && <Badge tone="info">{fill(o.safest, { plan: short(best.id).toLowerCase() })}</Badge>}</span>
        <Lanes options={x.options} />
        <ChevronRight className={s.go} size={18} aria-hidden="true" />
      </Link>
      <div className={s.cardFoot}><span>{fill(o.made, { day: shortDay(x.created) })}. {o.figures} {fill(o.one.unit, { n: rupee(r.unit) })}.</span><ButtonLink look="plain" icon={Copy} aria-label={fill(o.copyOf, { title: x.title.en })} href={`/app/farm/scenarios/new?from=${x.id}`}>{o.copy}</ButtonLink>{x.own && <Button look="plain" icon={Trash2} aria-label={fill(o.removeOf, { title: x.title.en })} onClick={() => say(o.removed, removePlan(x.id))}>{o.remove}</Button>}</div>
    </li>
  );
}
