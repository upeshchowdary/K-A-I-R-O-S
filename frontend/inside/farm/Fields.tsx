"use client";
/** Every field as one line, drawn on one scale: find it, see how it stands, open it. */
import { ChevronRight, Plus, Sprout } from "lucide-react";
import Link from "@/inside/Link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useHydrated } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import { usePageControl } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";
import { TONE } from "../desk/look";
import { Badge, Button, Empty, Ghost, Lined, PageHead, Panel, Search } from "../kit";
import { dayTag, fill } from "../words";
import { TONES, usePatches, type Patch } from "./data";
import { FieldForm } from "./forms";
import { Thumb } from "./Land";
import { useSay } from "./words";
import s from "./field.module.css";

const ORDER = { look: 0, ready: 1, untold: 2, fresh: 2, good: 3, rest: 4 };
export function Fields({ add }: { add?: boolean }) {
  const { t, land } = useSay();
  const f = t.fields;
  const router = useRouter();
  const ready = useHydrated();
  const all = usePatches();
  const [q, setQ] = useState("");
  const [stage, setStage] = useState("all");
  const [form, setForm] = useState(!!add);
  usePageControl("fields", (p) => {
    if (typeof p.q === "string") setQ(p.q);
    if (typeof p.stage === "string") setStage(p.stage);
    if (p.view === "map") router.push("/app/farm");
    if (typeof p.selected === "string") router.push(`/app/farm/fields/${p.selected}`);
    if (p.openAdd === true) setForm(true);
  });
  const stages = [...new Set(all.map((p) => p.stage as string))], on = stage === "all" || stages.includes(stage) ? stage : "all";
  const shown = all.filter((p) => (on === "all" || p.stage === on) && `${p.name} ${p.crop ?? ""} ${p.variety}`.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => ORDER[a.state] - ORDER[b.state]);
  const look = all.filter((p) => p.state === "look").length, ripe = all.filter((p) => p.state === "ready").length;
  const scale = Math.min(1.12, ...all.map((p) => 128 / (Math.sqrt(p.acres * 4046.86 * 1.5) * 1.22)));
  return (
    <>
      <PageHead title={f.title} back={{ href: "/app/farm", label: f.back }} note={all.length ? `${look === 0 ? f.lookNone : look === 1 ? f.lookOne : fill(f.look, { n: look })} ${ripe === 0 ? f.readyNone : ripe === 1 ? f.readyOne : fill(f.ready, { n: ripe })}` : undefined}><Button look="main" icon={Plus} onClick={() => setForm(true)}>{t.home.addField}</Button></PageHead>
      {!all.length ? (ready ? <Panel id="fields-list" title={f.title}><Empty icon={Sprout} title={t.home.empty} note={t.home.emptyNote}><Button look="main" big icon={Plus} onClick={() => setForm(true)}>{t.home.addField}</Button></Empty></Panel> : <Ghost h="24rem" />) : <>
        <div className={s.find}>
          <Search value={q} set={setQ} label={f.search} />
          <div className={s.chips} role="group" aria-label={f.stage}>{["all", ...stages].map((x) => <button key={x} type="button" aria-pressed={on === x} onClick={() => setStage(x)}>{x === "all" ? f.all : t.stages[x]}<span>{x === "all" ? all.length : all.filter((p) => p.stage === x).length}</span></button>)}</div>
        </div>
        <section className={s.list} aria-label={f.title}>
          <div className={s.cols} aria-hidden="true"><span>{f.col.field}</span><span>{f.col.growth}</span><span>{f.col.next}</span><span>{f.col.last}</span><span>{f.col.state}</span></div>
          <ul>{shown.map((p) => <Line key={p.id} p={p} scale={scale} land={land} />)}</ul>
          {!shown.length && <Empty icon={Sprout} title={f.none} note={f.noneNote}><Button onClick={() => { setQ(""); setStage("all"); }}>{f.clear}</Button></Empty>}
          <p className={s.foot} role="status"><span>{fill(f.count, { a: shown.length, b: all.length })}</span><span>{f.scale}</span></p>
        </section></>}
      {form && <FieldForm close={() => setForm(false)} />}
    </>
  );
}

function Line({ p, scale, land }: { p: Patch; scale: number; land: (n: number) => string }) {
  const { d } = useI18n();
  const { t, reading, day } = useSay();
  const f = t.fields;
  const now = useNow().getTime();
  const last = p.notes[0], said = last ? reading(last) : null;
  return (
    <li><Link href={`/app/farm/fields/${p.id}`}>
      <span className={s.pic}><Thumb bed={{ plot: p.plot, acres: p.acres }} scale={scale} w={140} h={74} /></span>
      <span className={s.name}><strong>{p.name}</strong><small>{[land(p.acres), p.crop ? `${p.crop}${p.variety ? ` ${p.variety}` : ""}` : p.untold ? "" : t.states.rest].filter(Boolean).join(", ")}</small></span>
      <span className={s.growth}>{p.grown !== null && p.day !== null ? <><Lined size="s" n={p.long / 5} fills={[{ from: 0, to: (p.grown * p.long) / 5, tone: p.state === "ready" ? "#d99a28" : TONE.profit }]} /><small>{fill(t.home.day, { a: p.day, b: p.long })}, {t.stages[p.stage]!.toLowerCase()}</small></> : <small>{p.untold ? d.inside.land.sign.untold : p.crop ? (p.day !== null ? fill(f.day, { n: p.day }) : f.noDay) : t.stages[p.stage]}</small>}</span>
      <span className={s.job}><em>{f.col.next}</em>{p.next ? <>{d.inside.jobs[p.next.id]?.short ?? p.next.title}<small>{dayTag(p.next.when, now)}</small></> : <small>{f.noJob}</small>}</span>
      <span className={s.last}><em>{f.col.last}</em>{said ? <>{said.value ? `${said.name}: ${said.value}` : said.name}<small>{day(last!.date)}</small></> : <small>{f.noReading}</small>}</span>
      <span className={s.state}><Badge tone={TONES[p.state]}>{t.states[p.state]}</Badge></span>
      <ChevronRight className={s.go} size={17} aria-hidden="true" />
    </Link></li>
  );
}
