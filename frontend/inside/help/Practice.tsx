"use client";
/** One practice: does it work and how sure are we, then how to do it and when not to, side by side and equally large. */
import { Ban, Bookmark, BookmarkCheck, CircleCheck, CircleHelp, ExternalLink, ListOrdered, MessageCircle, ShieldAlert, Sprout, TriangleAlert, type LucideIcon } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { Button, ButtonLink, Drawer, Facts, Item, List, Note, PageHead, Panel, say } from "@/inside/kit";
import { usePractice, useSavePractice, type PracticeView } from "@/lib/data/knowledge";
import { lt } from "@/lib/demo/types";
import { formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Line, Source } from "@/lib/knowledge/types";
import { fill } from "../words";
import { Photo } from "./Photo";
import { Proof, Standing } from "./Proof";
import s from "./know.module.css";

const Behind = createContext<{ sources: Source[]; open: (n: number) => void }>({ sources: [], open: () => {} });
/** The numbers of the sources behind a sentence. Each opens its source here, and is a link to the list at the foot as well. */
function Cite({ ids }: { ids?: string[] }) {
  const { d } = useI18n();
  const { sources, open } = useContext(Behind);
  const ns = [...new Set(ids ?? [])].map((id) => sources.findIndex((x) => x.id === id) + 1).filter((n) => n > 0).sort((a, b) => a - b);
  return ns.length ? <span className={s.cites}>{ns.map((n) => <a key={n} href={`#src-${n}`} aria-label={fill(d.inside.help.know.sourceRef, { n })} onClick={(e) => { e.preventDefault(); open(n); }}>{n}</a>)}</span> : null;
}
const Says = ({ l }: { l: Line }) => <>{l.t} <Cite ids={l.s} /></>;
const Lines = ({ items, icon: I }: { items: Line[]; icon: LucideIcon }) => <ul className={s.says}>{items.map((l) => <li key={l.t}><I size={18} strokeWidth={2} aria-hidden="true" /><span><Says l={l} /></span></li>)}</ul>;

function Told({ x }: { x: Source }) {
  const { d } = useI18n();
  const t = d.inside.help.know;
  return <><p><strong>{x.title}</strong></p><p>{x.by}. {x.in}, {x.year}. {t.kinds[x.kind]}. {x.read === "full text" ? t.readFull : t.readAbs}.</p></>;
}

function Page({ v, asOf }: { v: PracticeView; asOf: string }) {
  const { d, locale } = useI18n();
  const t = d.inside.help.know;
  const save = useSavePractice();
  const [source, setSource] = useState<number | null>(null);
  const { p, sources, fit } = v;
  const claim = p.verdict === "weak";
  const field = v.fields.find((f) => f.stages.some((x) => p.stages.includes(x))) ?? v.fields[0];
  const when = claim ? null : p.crops.includes("all") && !field ? t.fitGeneral : fit.level === "not-grown" ? null : fit.now && field ? fill(t.fitNow, { field: lt(field.name, locale) }) : fit.now ? null : t.fitLater;
  const keep = () => { save(p.id); say(v.saved ? t.removed : t.savedSay, () => save(p.id)); };
  const Sure = claim ? Ban : p.verdict === "works" ? CircleCheck : CircleHelp;
  const shown = source ? sources[source - 1] : null;
  const part = (id: string, title: string, children: ReactNode, note?: string) => <Panel id={id} title={title} note={note}>{children}</Panel>;
  return (
    <Behind.Provider value={{ sources, open: setSource }}>
      <PageHead back={{ href: "/app/knowledge", label: t.back }} title={p.title}><Button icon={v.saved ? BookmarkCheck : Bookmark} aria-pressed={v.saved} onClick={keep}>{v.saved ? t.saved : t.save}</Button><ButtonLink look="main" icon={MessageCircle} href={`/app/ask?topic=${p.id}`}>{t.ask}</ButtonLink></PageHead>
      <div className={s.top} data-page="">
        <section className={s.lead} data-v={p.verdict} aria-labelledby="verdict">
          <Photo photo={v.photo} />
          <h2 id="verdict" className={s.verdict}><Sure size={34} strokeWidth={1.9} aria-hidden="true" />{t.verdict[p.verdict]}</h2>
          <p className={s.answer}><Says l={p.answer} /></p>
          <p className={s.meta}><Proof s={p.strength} /><span>{t.tested[p.tested.in]}</span><strong>{t.unchecked}</strong></p>
          <div className={s.jump}><a href="#how"><ListOrdered size={18} aria-hidden="true" /><span><strong>{claim ? t.howClaim : t.how}</strong><small>{fill(t.toHow, { n: p.steps.length })}</small></span></a><a href="#dont" data-warn=""><TriangleAlert size={18} aria-hidden="true" /><span><strong>{claim ? t.dontClaim : t.dont}</strong><small>{p.dont.length === 1 ? t.toDontOne : fill(t.toDont, { n: p.dont.length })}</small></span></a></div>
          <div className={s.fit} data-level={fit.level}><h3>{t.fitTitle}</h3><p>{t.fit[fit.level]}{when && ` ${when}`}</p></div>
        </section>
        <Standing at={p.strength} why={<p><Says l={p.why} /></p>}><p className={s.place}><strong>{t.tested[p.tested.in]}</strong><Says l={p.tested.note} /></p></Standing>
      </div>

      <div className={s.two}>
        <div id="how" className={s.anchor}>{part("how-title", claim ? t.howClaim : t.how, <>
          <ol className={s.steps}>{p.steps.map((x) => <li key={x.when + x.t}><strong>{x.when}</strong><span>{x.t} <Cite ids={x.s} /></span></li>)}</ol>
          {p.amount && <Note tone="info"><strong>{t.amount}</strong><p><Says l={p.amount} /></p><p className={s.small}>{p.amount.place}</p></Note>}
          {p.pesticide && <Note tone="warn" icon={ShieldAlert}><strong>{t.pestRule}</strong> {t.pestNote}</Note>}
        </>)}</div>
        <div className={s.pile}>
          <section id="dont" className={s.dont} aria-labelledby="dont-title"><h2 id="dont-title"><TriangleAlert size={21} strokeWidth={2.1} aria-hidden="true" />{claim ? t.dontClaim : t.dont}</h2><Lines items={p.dont} icon={Ban} /></section>
          {p.risks.length > 0 && part("risks", t.risks, <Lines items={p.risks} icon={TriangleAlert} />)}
          {p.signs.length > 0 && part("signs", t.signs, <Lines items={p.signs} icon={CircleCheck} />)}
        </div>
      </div>

      <div className={s.two}>
        {part("found", t.foundTitle, <ul className={s.found}>{p.findings.map((f) => <li key={f.t}><p><Says l={f} /></p><Facts rows={[[f.where, f.size]]} /><small>{f.when}</small></li>)}</ul>)}
        <div className={s.pile}>
          {part("cost", `${t.cost}: ${t.costs[p.cost].toLowerCase()}`, <p className={s.plain}><Says l={p.costNote} /></p>)}
          {p.unknown.length > 0 && part("unknown", t.unknown, <Lines items={p.unknown} icon={CircleHelp} />)}
          {(v.related.length > 0 || p.grow) && <Panel id="related" title={t.related} flush><List>{v.related.map((r) => <Item key={r.p.id} title={r.p.title} note={<Proof s={r.p.strength} quiet />} href={`/app/knowledge/${r.p.id}`} />)}{p.grow && <Item icon={Sprout} tint="green" title={t.grow} note={t.growNote} href="/app/farm/grow" />}</List></Panel>}
        </div>
      </div>
      {part("sources", t.sources, <ol className={s.sources}>{sources.map((x, i) => <li key={x.id} id={`src-${i + 1}`}><Told x={x} /><a href={x.url} target="_blank" rel="noopener noreferrer">{t.open}<ExternalLink size={14} aria-hidden="true" /></a></li>)}</ol>, `${fill(t.sourcesNote, { date: formatDate(asOf) })} ${t.unchecked}.`)}
      {shown && <Drawer low title={fill(t.sourceRef, { n: source! })} note={fill(t.retrieved, { date: formatDate(shown.retrieved) })} close={() => setSource(null)}><div className={s.one}><Told x={shown} /></div><ButtonLink look="main" big icon={ExternalLink} href={shown.url} target="_blank" rel="noopener noreferrer">{t.open}</ButtonLink></Drawer>}
    </Behind.Provider>
  );
}

/** `id` was already checked by the page. */
export function Practice({ id }: { id: string }) {
  const { data, asOf } = usePractice(id);
  return data ? <Page key={id} v={data} asOf={asOf!} /> : null;
}
