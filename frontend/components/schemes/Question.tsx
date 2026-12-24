"use client";
/** One plain question at a time. "Not sure" is always an answer, and never a yes or a no. */
import { useEffect, useId, useRef, useState } from "react";
import { Lock } from "lucide-react";
import { fmt, useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import type { AnswerSheet } from "@/lib/data/schemes";
import { answerKeys, isUnsure, parseAnswer } from "@/lib/schemes/facts";
import { UNSURE, type Answers, type Question } from "@/lib/schemes/types";

export function QuestionBody({ q, sheet, onSaved }: { q: Question; sheet: AnswerSheet; onSaved?: () => void }) {
  const { d, locale } = useI18n();
  const t = d.schemes.q;
  const { answers, save, sample } = sheet;
  const done = (patch: Answers) => { save(patch); onSaved?.(); };
  const now = answers[q.id];
  const inputId = useId();
  const [num, setNum] = useState(typeof now === "string" && now !== UNSURE ? now : "");
  const [bad, setBad] = useState(false);
  const [rare, setRare] = useState<Record<string, string>>(() => Object.fromEntries((q.items ?? []).map((i) => { const v = answers[i.id]; return [i.id, typeof v === "string" && v !== UNSURE ? v : "none"]; })));
  const unsure = <button type="button" className="btn btn-quiet" aria-pressed={isUnsure(q, answers)} onClick={() => done(Object.fromEntries(answerKeys(q).map((k) => [k, UNSURE])))}>{t.unsure}</button>;
  const pick = (value: string | boolean, label: string) => (
    <button key={String(value)} type="button" className="btn btn-secondary" aria-pressed={now === value} onClick={() => done({ [q.id]: value })}>{label}</button>
  );

  if (q.kind === "number") {
    const submit = () => {
      const p = parseAnswer(q.id, num.trim().replace(",", "."));
      if (!p) { setBad(true); return; }
      done({ [p.key]: p.value });
    };
    return (
      <form className="sch-num" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
        <label htmlFor={inputId} className="sr-only">{lt(q.ask, locale)}</label>
        <span className="sch-num-in"><input id={inputId} className="input num" inputMode="decimal" autoComplete="off" value={num} aria-invalid={bad} aria-describedby={bad ? `${inputId}-bad` : undefined} onChange={(e) => { setNum(e.target.value); setBad(false); }} /><span>{t[q.unit!]}</span></span>
        <button type="submit" className="btn btn-primary">{t.save}</button>{unsure}
        {bad && <p id={`${inputId}-bad`} role="alert" className="sch-bad">{t.bad[q.unit!]}</p>}
        {q.unit === "acres" && sample && <p className="meta">{fmt(t.sample, { n: sample.acres })}</p>}
      </form>
    );
  }
  if (q.kind === "rare") {
    const any = Object.values(rare).some((v) => v !== "none");
    const set = (id: string, v: string) => setRare({ ...rare, [id]: rare[id] === v ? "none" : v });
    return (
      <div className="sch-rare">
        <ul>
          {q.items!.map((i) => (
            <li key={i.id} role="group" aria-label={lt(i.label, locale)}>
              <span>{lt(i.label, locale)}</span>
              <span className="sch-pills">
                {i.who
                  ? <><button type="button" className="chip" aria-pressed={rare[i.id] === "self"} onClick={() => set(i.id, "self")}>{t.me}</button><button type="button" className="chip" aria-pressed={rare[i.id] === "family"} onClick={() => set(i.id, "family")}>{t.family}</button></>
                  : <button type="button" className="chip" aria-pressed={rare[i.id] === "yes"} onClick={() => set(i.id, "yes")}>{t.yes}</button>}
              </span>
            </li>
          ))}
        </ul>
        <div className="sch-pills"><button type="button" className="btn btn-primary" onClick={() => done(rare)}>{any ? t.save : t.none}</button>{unsure}</div>
      </div>
    );
  }
  return (
    <div className="sch-pills" data-stack={q.kind === "choice" ? "" : undefined}>
      {q.kind === "yesno" && <>{pick(true, t.yes)}{pick(false, t.no)}</>}
      {q.kind === "who" && <>{pick("none", t.whoNone)}{pick("self", t.whoSelf)}{pick("family", t.whoFamily)}</>}
      {q.kind === "choice" && q.options!.map((o) => pick(o.value, lt(o.label, locale)))}
      {unsure}
    </div>
  );
}

export function QuestionCard({ q, note, sheet, titleId }: { q: Question; note?: string; sheet: AnswerSheet; titleId: string }) {
  const { d, locale } = useI18n();
  const head = useRef<HTMLHeadingElement>(null);
  const answered = useRef(false);
  // after an answer the next question takes its place: carry the keyboard and the screen reader with it
  useEffect(() => { if (answered.current) { answered.current = false; head.current?.focus({ preventScroll: true }); } }, [q.id]);
  return (
    <section className="sch-q" aria-labelledby={titleId}>
      <p className="meta">{d.schemes.q.title}{note && <>. {note}</>}</p>
      <h2 id={titleId} ref={head} tabIndex={-1}>{lt(q.ask, locale)}</h2>
      <p className="sch-help">{lt(q.help, locale)}</p>
      {(q.sensitive || q.kind === "rare") && <p className="sch-private"><Lock aria-hidden />{d.schemes.q.private}</p>}
      <QuestionBody key={q.id} q={q} sheet={sheet} onSaved={() => { answered.current = true; }} />
    </section>
  );
}
