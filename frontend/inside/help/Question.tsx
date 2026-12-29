"use client";
/** One plain question at a time, and what has been answered so far. "Not sure" is always an answer, and never a yes or a no. */
import { CircleCheck, Lock, Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Choice, Drawer, Field, Input, say } from "@/inside/kit";
import type { AnswerSheet } from "@/lib/data/schemes";
import { lt } from "@/lib/demo/types";
import { useI18n } from "@/lib/i18n";
import { answerKeys, applies, isAnswered, isPrivate, isUnsure, parseAnswer, QUESTIONS } from "@/lib/schemes/facts";
import { UNSURE, type Answers, type Question } from "@/lib/schemes/types";
import { shutSheet } from "../supply/say";
import { fill } from "../words";
import s from "./schemes.module.css";

const secret = (q: Question) => answerKeys(q).some(isPrivate);

export function useAnswerText() {
  const { d, locale } = useI18n();
  const t = d.inside.help.schemes;
  return (q: Question, a: Answers): string => {
    if (isUnsure(q, a)) return t.answers.notSure;
    const v = a[q.id];
    if (q.kind === "yesno") return v ? t.q.yes : t.q.no;
    if (q.kind === "who") return v === "none" ? t.q.whoNone : v === "self" ? t.q.whoSelf : t.q.whoFamily;
    if (q.kind === "number") return fill(q.unit === "acres" ? t.answers.acres : t.answers.years, { n: String(v) });
    if (q.kind === "choice") return lt(q.options!.find((o) => o.value === v)?.label, locale);
    const some = q.items!.filter((i) => a[i.id] !== "none");
    return some.length ? some.map((i) => lt(i.label, locale)).join("; ") : t.q.none;
  };
}

/** The ways to answer. One press is enough, except where a number or several lines are asked for. */
export function Answer({ q, sheet, done }: { q: Question; sheet: AnswerSheet; done?: () => void }) {
  const { d, locale } = useI18n();
  const t = d.inside.help.schemes.q;
  const { answers, save, sample } = sheet;
  const now = answers[q.id];
  const [num, setNum] = useState(typeof now === "string" && now !== UNSURE ? now : "");
  const [bad, setBad] = useState(false);
  const [rare, setRare] = useState<Record<string, string>>(() => Object.fromEntries((q.items ?? []).map((i) => { const v = answers[i.id]; return [i.id, typeof v === "string" && v !== UNSURE ? v : "none"]; })));
  const keep = (patch: Answers) => { save(patch); done?.(); };
  const unsure = <button type="button" className={s.unsure} aria-pressed={isUnsure(q, answers)} onClick={() => keep(Object.fromEntries(answerKeys(q).map((k) => [k, UNSURE])))}>{t.unsure}</button>;

  if (q.kind === "number") {
    const send = () => { const p = parseAnswer(q.id, num.trim().replace(",", ".")); if (p) keep({ [p.key]: p.value }); else setBad(true); };
    return (
      <form className={s.number} noValidate onSubmit={(e) => { e.preventDefault(); send(); }}>
        <Field label={lt(q.ask, locale)} error={bad ? t.bad[q.unit!] : undefined} hint={q.unit === "acres" && sample ? fill(t.sample, { n: sample.acres }) : undefined}>{(a) => <Input {...a} inputMode="decimal" autoComplete="off" value={num} after={t[q.unit!]} onChange={(e) => { setNum(e.target.value); setBad(false); }} />}</Field>
        <div className={s.send}><Button type="submit" look="main" big>{t.save}</Button>{unsure}</div>
      </form>
    );
  }
  if (q.kind === "rare") {
    const any = Object.values(rare).some((v) => v !== "none");
    return (
      <div className={s.rare}>
        <ul>{q.items!.map((i) => { const label = lt(i.label, locale); const set = (v: string) => setRare({ ...rare, [i.id]: v }); return <li key={i.id}><p>{label}</p><Choice label={label} on={rare[i.id]!} set={set} items={i.who ? [{ id: "none", label: t.no }, { id: "self", label: t.me }, { id: "family", label: t.family }] : [{ id: "none", label: t.no }, { id: "yes", label: t.yes }]} /></li>; })}</ul>
        <div className={s.send}><Button look="main" big onClick={() => keep(rare)}>{any ? t.save : t.none}</Button>{unsure}</div>
      </div>
    );
  }
  const ways: [string | boolean, string][] = q.kind === "yesno" ? [[true, t.yes], [false, t.no]] : q.kind === "who" ? [["none", t.whoNone], ["self", t.whoSelf], ["family", t.whoFamily]] : q.options!.map((o) => [o.value, lt(o.label, locale)]);
  return <div className={s.ways} data-two={q.kind === "yesno" || undefined}>{ways.map(([v, label]) => <button key={String(v)} type="button" aria-pressed={now === v} onClick={() => keep({ [q.id]: v })}>{label}</button>)}{unsure}</div>;
}

const Private = () => { const { d } = useI18n(); return <p className={s.private}><Lock size={15} strokeWidth={2.2} aria-hidden="true" />{d.inside.help.schemes.q.private}</p>; };

/** The question that matters most now. After an answer the next one takes its place, and the keyboard goes with it. */
export function Ask({ q, note, first, sheet, children }: { q: Question; note?: string; first?: boolean; sheet: AnswerSheet; children?: ReactNode }) {
  const { d, locale } = useI18n();
  const t = d.inside.help.schemes.q;
  const head = useRef<HTMLHeadingElement>(null);
  const answered = useRef(false);
  useEffect(() => { if (answered.current) { answered.current = false; head.current?.focus({ preventScroll: true }); } }, [q.id]);
  return (
    <section className={s.ask} aria-labelledby="ask-now">
      <p className={s.kicker}>{first ? t.first : t.next}</p>
      <div key={q.id} className={s.turn}>
        <h2 id="ask-now" ref={head} tabIndex={-1}>{lt(q.ask, locale)}</h2>
        <p className={s.help}>{lt(q.help, locale)}</p>
        <Answer q={q} sheet={sheet} done={() => { answered.current = true; }} />
        {secret(q) && <Private />}
        {note && <p className={s.settles}>{note}</p>}
      </div>
      {children}
    </section>
  );
}
export function NoMore({ unsure }: { unsure: boolean }) {
  const { d } = useI18n();
  const t = d.inside.help.schemes.q;
  return <section className={s.ask} data-done="" role="status"><CircleCheck size={30} strokeWidth={1.8} aria-hidden="true" /><h2>{t.done}</h2><p className={s.help}>{unsure ? t.doneUnsure : t.doneNote}</p></section>;
}

/** A question opened on its own: to answer a rule, or to change what was said. `from` is where the keyboard goes back to. */
export function AskSheet({ q, sheet, close, from }: { q: Question; sheet: AnswerSheet; close: () => void; from?: string }) {
  const { d, locale } = useI18n();
  const back = () => { close(); if (from) requestAnimationFrame(() => document.getElementById(from)?.focus({ preventScroll: true })); };
  return <Drawer low title={lt(q.ask, locale)} note={lt(q.help, locale)} close={back}><Answer q={q} sheet={sheet} done={() => { say(d.inside.help.schemes.q.saved); back(); }} />{secret(q) && <Private />}</Drawer>;
}

const saidSoFar = (a: Answers) => QUESTIONS.filter((q) => isAnswered(q, a) && applies(q, a));
export const useFactCount = (sheet: AnswerSheet) => saidSoFar(sheet.answers).length;

/** What the farmer has said so far. Any of it can be changed, and all of it can be thrown away. */
export function FactsSheet({ sheet, close }: { sheet: AnswerSheet; close: () => void }) {
  const { d, locale } = useI18n();
  const t = d.inside.help.schemes.answers;
  const text = useAnswerText();
  const [open, setOpen] = useState<Question | null>(null);
  const rows = saidSoFar(sheet.answers);
  const clear = () => { const old = sheet.answers; sheet.clear(); say(t.cleared, () => sheet.save(old)); shutSheet(); }; // the way back lies on the page, under an open sheet nobody could press it
  return (
    <Drawer title={t.title} note={rows.length ? t.note : t.empty} close={close}>
      {rows.length > 0 && <ul className={s.facts}>{rows.map((q) => <li key={q.id}><button id={`fact-${q.id}`} type="button" aria-haspopup="dialog" onClick={() => setOpen(q)}><span><small>{lt(q.ask, locale)}</small><strong>{secret(q) ? <><Lock size={13} strokeWidth={2.4} aria-hidden="true" />{t.private}</> : text(q, sheet.answers)}</strong></span><Pencil size={15} aria-hidden="true" /><span className="sr">{t.change}</span></button></li>)}</ul>}
      <p className={s.small}>{t.keep}</p>
      {rows.length > 0 && <Button look="danger" icon={Trash2} onClick={clear}>{t.clear}</Button>}
      {open && <AskSheet q={open} sheet={sheet} from={`fact-${open.id}`} close={() => setOpen(null)} />}
    </Drawer>
  );
}
