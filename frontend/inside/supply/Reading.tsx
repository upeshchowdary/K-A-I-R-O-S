"use client";
/** An Eye reading in words. Over the photo: what it is and how sure. Below it: what to do, what is approved, and how it was read. Nothing here goes beyond the reading. */
import { ArrowRight, ExternalLink, NotebookPen, ShieldAlert, ShieldCheck } from "lucide-react";
import Link from "@/inside/Link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useFields } from "@/grain/app/data";
import { useToday } from "@/grain/app/now";
import { gradeLabel, nutrientKg } from "@/lib/eye/fert";
import type { FertilizerReading, LabelSays, LeafReading, PesticideReading } from "@/lib/eye/types";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Choice, desk, Drawer, Facts, kit, Lined, Note, Panel, say } from "../kit";
import { fill, shortDay } from "../words";
import { packOf } from "./pack";
import { money, month, shutSheet } from "./say";
import { keepNote, useSupply } from "./store";
import s from "./eye.module.css";

type Read = LeafReading | PesticideReading | FertilizerReading;
/** Names come as titles ("Brown Spot"); inside a sentence they are ordinary words. Letters that stand for a name (BLB) stay. */
const low = (x: string) => x.replace(/\b[A-Z][a-z]+/g, (w) => w.toLowerCase());
const STOP = ["BANNED", "REFUSED_REGISTRATION", "WITHDRAWN"];
const NUTRIENT: Record<string, string> = { N: "#157a4c", P2O5: "#d9820f", K2O: "#2f6fde", S: "#c9a227", Zn: "#7d8f85" };

export function Verdict({ a, sample }: { a: Read; sample: boolean }) {
  const { d } = useI18n(), t = d.inside.supply.eye;
  const router = useRouter(), today = useToday();
  const [noting, setNoting] = useState(false);
  const check = () => { const pack = packOf(a, today); if (pack) { useSupply.setState({ pack, draft: null }); router.push("/app/inputs/check?product=pack"); } };
  return (
    <>
      {a.kind === "leaf" ? <LeafWords a={a} /> : a.kind === "pesticide" ? <PestWords a={a} /> : <FertWords a={a} />}
      {sample ? <p className={s.only}>{t.sampleNote}</p> : <div className={s.acts}>{a.kind === "leaf" ? <Button big look="main" icon={NotebookPen} onClick={() => setNoting(true)}>{t.keep.button}</Button> : packOf(a, today) && <Button big look="main" icon={ShieldCheck} onClick={check}>{t.check}</Button>}</div>}
      {noting && a.kind === "leaf" && <Keep a={a} close={() => setNoting(false)} />}
    </>
  );
}

function LeafWords({ a }: { a: LeafReading }) {
  const { d } = useI18n(), t = d.inside.supply.eye.leaf;
  const top = a.guesses[0], accepted = a.decision === "ACCEPTED_TRIAGE" && !!top, healthy = accepted && top.kind === "healthy", rest = a.guesses.slice(1);
  const counted = !a.agreedBy && !a.singleOpinion && a.guesses.some((g) => g.p > 0);
  return (
    <>
      <p className={s.kind}><Badge tone={accepted ? "good" : "warn"}>{accepted ? (a.agreedBy ? t.agree : fill(t.sure, { n: Math.round(top.p * 100) })) : t.not}</Badge>{a.crop.en}</p>
      <h2>{accepted ? (healthy ? t.healthy : fill(t.likely, { name: low(top.name.en) })) : a.decision === "UNSUPPORTED" || !top ? (a.singleOpinion ? t.cant : t.outside) : fill(t.maybe, { name: low(top.name.en) })}{!accepted && a.singleOpinion && rest.map((g) => <span key={g.label}> {fill(t.or, { name: low(g.name.en) })}</span>)}</h2>
      {counted && <div className={s.guess}>{(accepted ? a.guesses.slice(0, 1) : a.guesses).map((g) => <p key={g.label}><span>{g.name.en}</span><Lined n={50} fills={[{ from: 0, to: g.p * 50, tone: accepted ? "#157a4c" : "#d9820f" }]} /><b>{Math.round(g.p * 100)}%</b></p>)}<small>{t.line}</small></div>}
      {a.seen && <p><strong>{t.seen}.</strong> {a.seen.en}</p>}
      {!accepted && a.decision !== "UNSUPPORTED" && <p>{t.unsure}</p>}
      {!healthy && <Note tone="warn" icon={ShieldAlert}>{t.confirm}</Note>}
    </>
  );
}
function PestWords({ a }: { a: PesticideReading }) {
  const { d } = useI18n(), t = d.inside.supply.eye.pest, w = d.inside.supply.eye.label;
  const stop = STOP.includes(a.legalStatus), name = a.composition ?? a.labelSays?.product;
  return (
    <>
      <p className={s.kind}>{a.categories.map((c) => <Badge key={c} tone="plain">{t.kinds[c] ?? c}</Badge>)}{t.from}</p>
      <h2>{name ?? t.noName}</h2>
      {a.composition && a.labelSays?.product && <p>{a.labelSays.product}</p>}
      <Note tone={stop ? "bad" : a.legalStatus === "NOT_ON_LIST" ? "good" : "warn"} icon={stop || a.legalStatus !== "NOT_ON_LIST" ? ShieldAlert : ShieldCheck}><strong>{t.legal[a.legalStatus]}</strong>{a.restrictions.map((x) => <p key={x.chemical}>{x.chemical}{x.note ? `: ${x.note}` : ""}</p>)}</Note>
      {a.expired && <Note tone="bad" icon={ShieldAlert}><strong>{t.expired}</strong></Note>}
      {a.readingsDiffer ? <Differ list={a.readingsDiffer} /> : a.composition && <p>{a.compositionConfirmed ? t.agree : t.confirm}</p>}
      {!a.composition && a.labelSays && <small>{w.note}</small>}
      <Facts rows={[...(a.printedMrpPaise !== null ? [[t.mrp, money(a.printedMrpPaise)] as [ReactNode, ReactNode]] : []), ...(a.expiresOn ? [[t.expiry, /^\d{4}-\d{2}/.test(a.expiresOn) ? month(a.expiresOn.slice(0, 7)) : a.expiresOn] as [ReactNode, ReactNode]] : [])]} />
    </>
  );
}
function FertWords({ a }: { a: FertilizerReading }) {
  const { d } = useI18n(), t = d.inside.supply.eye.fert;
  return (
    <>
      <p className={s.kind}>{a.grade.length > 0 && <Badge tone={a.fcoGrade ? "good" : "warn"}>{gradeLabel(a.grade)}</Badge>}{t.grade}</p>
      <h2>{a.product.en}</h2>
      {a.readingsDiffer ? <Differ list={a.readingsDiffer} /> : a.grade.length === 0 ? <p>{t.noGrade}</p> : null}
      {a.grade.length > 0 && a.gradeConfirmed && <p>{d.inside.supply.eye.pest.agree}</p>}
      {a.grade.length > 0 && <p>{a.fcoGrade ? t.standard : t.notStandard}</p>}
      {a.printedMrpPaise !== null && <Facts rows={[[t.mrp, money(a.printedMrpPaise)]]} />}
      <Note tone="info">{t.dose}</Note>
    </>
  );
}
function Differ({ list }: { list: string[] }) { const { d } = useI18n(), t = d.inside.supply.eye.label; return <Note tone="warn" icon={ShieldAlert}><strong>{t.differ}</strong><ul className={s.differ}>{list.map((x) => <li key={x}>{x}</li>)}</ul><p>{t.how}</p></Note>; }
function Says({ x }: { x: LabelSays }) {
  const { d } = useI18n(), t = d.inside.supply.eye.label;
  const rows = (["product", "type", "uses", "maker"] as const).flatMap((k) => (x[k] ? [[t[k], x[k]] as [ReactNode, ReactNode]] : []));
  return rows.length ? <Panel id="says" title={t.title!} note={t.note} className={desk.w5}><Facts rows={rows} /></Panel> : null;
}

export function Details({ a, when }: { a: Read; when: string | null }) {
  const { d } = useI18n(), t = d.inside.supply.eye;
  if (a.kind === "leaf") {
    const accepted = a.decision === "ACCEPTED_TRIAGE", healthy = a.guesses[0]?.kind === "healthy";
    const products = (accepted || (a.singleOpinion && a.registered.length > 0)) && !healthy;
    return (
      <div className={`${kit.grid} ${s.below}`}>
        <Panel id="todo" title={t.leaf.todo} className={products || a.signs ? desk.w7 : desk.w12}><ol className={s.todo}>{a.steps.map((x, i) => <li key={i}>{x.en}</li>)}</ol>{!healthy && <p className={s.quiet}>{t.leaf.confirm}</p>}</Panel>
        {(products || a.signs) && <div className={`${desk.w5} ${kit.stack}`}>
          {a.signs && <Panel id="signs" title={t.leaf.signs}><p className={s.signs}>{a.signs.en}</p></Panel>}
          {products && <Panel id="listed" title={accepted ? t.leaf.registered : t.leaf.registeredIf}>{a.registered.length ? <><ul className={s.chips}>{a.registered.map((x) => <li key={x.active + x.formulation}><strong>{x.active}</strong>{x.formulation && ` ${x.formulation}`}</li>)}</ul><p className={s.quiet}>{t.leaf.registeredNote}</p></> : <p className={s.quiet}>{a.registeredNone?.en ?? t.leaf.none}</p>}</Panel>}
        </div>}
        {when && <How when={when}>{a.model.trainedOn.en}</How>}
      </div>
    );
  }
  if (a.kind === "pesticide") return (
    <div className={`${kit.grid} ${s.below}`}>
      <Panel id="uses" title={t.pest.approved} className={a.usesStatus !== "MATCHED" && a.labelSays ? desk.w7 : desk.w12}>{a.uses.length ? <Facts rows={a.uses.map((u) => [u.crop, u.targets])} /> : <p className={s.signs}>{t.pest.approvedNone}</p>}<p className={s.quiet}>{a.usesNote.en}</p><div className={s.warn}><Note tone="warn" icon={ShieldAlert}>{t.pest.notice}</Note></div></Panel>
      {a.usesStatus !== "MATCHED" && a.labelSays && <Says x={a.labelSays} />}
      <How when={when}><span className={s.links}>{t.pest.source}{a.usesSourceUrl && <a href={a.usesSourceUrl} target="_blank" rel="noreferrer">{fill(t.pest.uses, { day: shortDay(a.usesAsOf) })}<ExternalLink size={13} aria-hidden="true" /></a>}<a href={a.legalSourceUrl} target="_blank" rel="noreferrer">{fill(t.pest.bans, { day: shortDay(a.legalAsOf) })}<ExternalLink size={13} aria-hidden="true" /></a></span></How>
    </div>
  );
  const kg = a.packKg ?? 100, parts = a.grade.map((g) => ({ g, n: nutrientKg(g.pct, kg) }));
  return (
    <div className={`${kit.grid} ${s.below}`}>
      {a.grade.length > 0 && <Panel id="bag" title={a.packKg ? fill(t.fert.bag, { n: a.packKg }) : t.fert.grade} note={a.packKg ? t.fert.line : undefined} className={desk.w12}>
        {a.packKg && <div className={s.bag}><Lined size="l" n={kg} fills={parts.map((p, i) => { const from = parts.slice(0, i).reduce((x, y) => x + y.n, 0); return { from, to: from + p.n, tone: NUTRIENT[p.g.key]! }; })} /></div>}
        <ul className={s.parts}>{parts.map((p) => <li key={p.g.key}><i style={{ background: NUTRIENT[p.g.key] }} aria-hidden="true" /><strong>{t.fert.names[p.g.key]}</strong><span>{p.g.pct}%{a.packKg ? `, ${fill(t.fert.kg, { n: p.n })}` : ""}</span></li>)}{a.packKg && <li><i data-rest="" aria-hidden="true" /><span>{t.fert.rest}</span></li>}</ul>
      </Panel>}
      {a.roles.length > 0 && <Panel id="does" title={t.fert.does} className={desk.w5}><ul className={s.plain}>{a.roles.map((x) => <li key={x.key}>{x.text.en}</li>)}</ul></Panel>}
      {a.timing.length > 0 && <Panel id="when" title={t.fert.when} className={desk.w7}><ul className={s.plain}>{a.timing.map((x, i) => <li key={i}>{x.en}</li>)}</ul><p className={s.quiet}>{t.fert.dose}</p></Panel>}
      {!a.fcoGrade && a.labelSays && <Says x={a.labelSays} />}
      {when && <How when={when} />}
    </div>
  );
}
function How({ when, children }: { when: string | null; children?: ReactNode }) { const { d } = useI18n(); return <p className={`${desk.w12} ${s.how}`}><strong>{d.inside.supply.eye.how}</strong> {when} {children}</p>; }

function Keep({ a, close }: { a: LeafReading; close: () => void }) {
  const { d } = useI18n(), t = d.inside.supply.eye.keep;
  const today = useToday(), fields = useFields(), crop = fields.find((f) => f.crop) ?? fields[0];
  const [field, setField] = useState(crop?.id ?? ""), [saved, setSaved] = useState<string | null>(null);
  const top = a.guesses[0], accepted = a.decision === "ACCEPTED_TRIAGE" && !!top;
  const words = accepted && top.kind === "healthy" ? t.healthy : accepted ? fill(t.likely, { name: low(top.name.en) }) : top ? fill(t.maybe, { name: low(top.name.en) }) : t.cant;
  const save = () => { const undo = keepNote({ fieldId: field, date: today, type: words.slice(0, 160), value: "", unit: "", note: a.seen?.en.slice(0, 280) }); setSaved(field); say(t.saved, () => { undo(); setSaved(null); }); };
  const at = fields.find((f) => f.id === (saved ?? field));
  return (
    <Drawer title={t.title} note={t.note} close={close}>
      {!fields.length ? <Note>{t.none}</Note> : (
        <div className={`${kit.form} ${s.keep}`}>
          <div><p>{t.field}</p><Choice wide label={t.field} on={field} set={(x) => { setField(x); setSaved(null); }} items={fields.map((f) => ({ id: f.id, label: f.name.en, note: f.crop?.en }))} /></div>
          <div><p>{t.what}</p><blockquote><strong>{words}</strong>{a.seen && <span>{a.seen.en}</span>}</blockquote></div>
          {saved ? <Link href={`/app/farm/fields/${saved}`} className={s.see}>{fill(t.see, { field: at?.name.en ?? "" })}<ArrowRight size={17} aria-hidden="true" /></Link> : <Button big look="main" onClick={save}>{t.save}</Button>}
          {saved && <Button look="plain" onClick={() => shutSheet()}>{d.inside.desk.shut}</Button>}
        </div>)}
    </Drawer>
  );
}
