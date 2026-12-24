"use client";
/** What the farmer has said so far, reused by every scheme. Any answer can be changed in place. */
import { useState } from "react";
import { fmt, useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import type { AnswerSheet } from "@/lib/data/schemes";
import { QuestionBody } from "@/components/schemes/Question";
import { applies, isAnswered, isUnsure, QUESTIONS } from "@/lib/schemes/facts";
import type { Answers, Question } from "@/lib/schemes/types";

export function useAnswerText() {
  const { d, locale } = useI18n();
  const t = d.schemes;
  return (q: Question, a: Answers): string => {
    if (isUnsure(q, a)) return t.answers.notSure;
    const v = a[q.id];
    if (q.kind === "yesno") return v ? t.q.yes : t.q.no;
    if (q.kind === "who") return v === "none" ? t.q.whoNone : v === "self" ? t.q.whoSelf : t.q.whoFamily;
    if (q.kind === "number") return q.unit === "acres" ? fmt(t.answers.acres, { n: String(v) }) : fmt(t.answers.years, { n: String(v) });
    if (q.kind === "choice") return lt(q.options!.find((o) => o.value === v)?.label, locale);
    const ticked = q.items!.filter((i) => a[i.id] !== "none");
    return ticked.length ? ticked.map((i) => lt(i.label, locale)).join("; ") : t.q.none;
  };
}

export function AnswerList({ sheet, only }: { sheet: AnswerSheet; only?: Question[] }) {
  const { d, locale } = useI18n();
  const t = d.schemes.answers;
  const text = useAnswerText();
  const [open, setOpen] = useState<string | null>(null);
  const [cleared, setCleared] = useState(false);
  const rows = only ?? QUESTIONS.filter((q) => isAnswered(q, sheet.answers) && applies(q, sheet.answers));
  return (
    <section className="sch-ans" id="facts" aria-labelledby="sch-ans-h">
      <h2 id="sch-ans-h" className="sch-h">{t.title}</h2>
      {rows.length === 0 && <p className="meta" role="status">{cleared ? t.cleared : t.empty}</p>}
      {rows.length > 0 && (
        <ul>
          {rows.map((q) => (
            <li key={q.id}>
              <div className="sch-ans-row"><span>{lt(q.ask, locale)}</span><b>{text(q, sheet.answers)}</b>
                <button id={`sch-ch-${q.id}`} type="button" className="link" aria-expanded={open === q.id} aria-label={`${open === q.id ? t.close : t.change}: ${lt(q.ask, locale)}`} onClick={() => setOpen(open === q.id ? null : q.id)}>{open === q.id ? t.close : t.change}</button></div>
              {open === q.id && <div className="sch-ans-edit"><p className="sch-help">{lt(q.help, locale)}</p><QuestionBody q={q} sheet={sheet} onSaved={() => { document.getElementById(`sch-ch-${q.id}`)?.focus(); setOpen(null); }} /></div>}
            </li>
          ))}
        </ul>
      )}
      <p className="meta">{t.keep}</p>
      {!only && rows.length > 0 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => { sheet.clear(); setCleared(true); }}>{t.clear}</button>}
    </section>
  );
}
