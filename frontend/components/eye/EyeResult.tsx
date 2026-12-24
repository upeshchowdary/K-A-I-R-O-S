"use client";
import { ExternalLink } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { formatMoney } from "@/lib/format";
import { Notice, Status } from "@/components/ui/primitives";
import { nutrientKg, gradeLabel } from "@/lib/eye/fert";
import type { EyeKind, FertilizerReading, LabelSays, LeafReading, PesticideReading, QualityIssue } from "@/lib/eye/types";

const pct = (p: number) => Math.round(p * 100);
const fill = (t: string, k: string, v: string | number) => t.replace(`{${k}}`, String(v));

function Meter({ value, tone }: { value: number; tone: "ok" | "warn" }) {
  return (
    <span className="eye-meter" data-tone={tone} role="img" aria-hidden>
      <span style={{ transform: `scaleX(${Math.max(0.02, Math.min(1, value))})` }} />
    </span>
  );
}

export function LeafView({ r }: { r: LeafReading }) {
  const { d, locale } = useI18n();
  const t = d.eye.leaf;
  const top = r.guesses[0];
  const accepted = r.decision === "ACCEPTED_TRIAGE";
  const rest = accepted ? r.guesses.slice(1) : r.guesses;
  return (
    <article className="eye-card" aria-labelledby="eye-ans">
      <p className="eye-kicker">{t.kicker} · {lt(r.crop, locale)}</p>
      {accepted && top ? (
        <>
          <p className="eye-sub">{t.likely}</p>
          <h2 id="eye-ans" className="eye-h">{lt(top.name, locale)}</h2>
          {r.agreedBy
            ? <p className="eye-conf meta">{t.agreed}</p>
            : <div className="eye-conf"><Meter value={top.p} tone="ok" /><span className="tnum">{fill(t.confidence, "p", pct(top.p))}</span></div>}
        </>
      ) : (
        <h2 id="eye-ans" className="eye-h eye-h-sm">{r.decision === "UNSUPPORTED" ? (r.singleOpinion ? t.cantConfirm : t.unsupported) : r.singleOpinion ? t.possible : t.unsure}</h2>
      )}
      {rest.length > 0 && (
        <ul className="eye-guesses" aria-label={accepted ? undefined : t.unsure}>
          {rest.map((g) => (
            r.singleOpinion
              ? <li key={g.label} className="eye-possible"><b>{lt(g.name, locale)}</b></li>
              : <li key={g.label}><span>{lt(g.name, locale)}</span><Meter value={g.p} tone="warn" /><span className="tnum meta">{pct(g.p)}%</span></li>
          ))}
        </ul>
      )}
      {r.seen && <section className="eye-sec"><h3>{t.seen}</h3><p>{lt(r.seen, locale)}</p></section>}
      {r.signs && <section className="eye-sec"><h3>{t.signs}</h3><p>{lt(r.signs, locale)}</p></section>}
      <section className="eye-sec">
        <h3>{t.todo}</h3>
        <ol className="eye-steps">{r.steps.map((s, i) => <li key={i}>{lt(s, locale)}</li>)}</ol>
      </section>
      {(accepted || (r.singleOpinion && r.registered.length > 0)) && top?.kind !== "healthy" && (
        <section className="eye-sec">
          <h3>{accepted ? t.registered : t.registeredIf}</h3>
          {r.registered.length ? (
            <>
              <ul className="eye-chips">{r.registered.map((a) => <li key={a.active + a.formulation}><b>{a.active}</b>{a.formulation && <span> {a.formulation}</span>}</li>)}</ul>
              <p className="meta">{t.registeredNote}</p>
            </>
          ) : <p className="meta">{r.registeredNone ? lt(r.registeredNone, locale) : t.noneRegistered}</p>}
        </section>
      )}
      {top?.kind !== "healthy" && <Notice tone="info" title={t.confirm} />}
      <p className="eye-foot meta">{t.model} {r.model.id} · {lt(r.model.trainedOn, locale)}</p>
    </article>
  );
}

export function PesticideView({ r }: { r: PesticideReading }) {
  const { d } = useI18n();
  const t = d.eye.pest;
  const stop = ["BANNED", "REFUSED_REGISTRATION", "WITHDRAWN"].includes(r.legalStatus);
  const legalTone = stop ? "bad" : r.legalStatus === "RESTRICTED" || r.legalStatus === "UNKNOWN" ? "warn" : "ok";
  return (
    <article className="eye-card" aria-labelledby="eye-ans">
      <p className="eye-kicker">{t.kicker} · {t.read}</p>
      <h2 id="eye-ans" className="eye-h eye-h-sm">{r.composition ?? r.labelSays?.product ?? "—"}</h2>
      {r.composition && r.labelSays?.product && <p className="eye-sub">{r.labelSays.product}</p>}
      {r.readingsDiffer ? (
        <Notice tone="warn" title={d.eye.labelSays.differ}>
          <ul className="eye-differ">{r.readingsDiffer.map((x) => <li key={x}>{x}</li>)}</ul>
          <p>{d.eye.labelSays.differHow}</p>
        </Notice>
      ) : r.composition && <p className="meta">{r.compositionConfirmed ? d.eye.labelSays.agreed : t.confirmComposition}</p>}
      {r.categories.length > 0 && (
        <p className="eye-tags">{r.categories.map((c) => <Status key={c} tone="none">{(t.category as Record<string, string>)[c] ?? c}</Status>)}</p>
      )}
      <Notice tone={legalTone} title={t.legalStatus[r.legalStatus]}>
        {r.restrictions.map((x) => <p key={x.chemical}>{x.chemical}{x.note ? `: ${x.note}` : ""}</p>)}
      </Notice>
      <section className="eye-sec">
        <h3>{t.approved}</h3>
        {r.uses.length ? (
          <ul className="eye-uses">{r.uses.map((u) => <li key={u.crop + u.targets}><b>{u.crop}</b><span>{u.targets}</span></li>)}</ul>
        ) : <p className="meta">{t.approvedNone}</p>}
        <p className="meta">{r.usesNote.en}</p>
      </section>
      {r.usesStatus !== "MATCHED" && r.labelSays && <LabelSaysView s={r.labelSays} />}
      <dl className="eye-facts">
        {r.printedMrpPaise !== null && <div><dt>{t.mrp}</dt><dd className="tnum">{formatMoney(r.printedMrpPaise)}</dd></div>}
        {r.expiresOn && <div><dt>{t.expiry}</dt><dd className="tnum">{r.expiresOn}{r.expired && <Status tone="bad">{t.expired}</Status>}</dd></div>}
      </dl>
      <Notice tone="info" title={t.notice} />
      <p className="eye-foot meta">
        {t.source}:{" "}
        {r.usesSourceUrl && <a className="link" href={r.usesSourceUrl} target="_blank" rel="noreferrer">CIB&amp;RC {r.usesAsOf} <ExternalLink aria-hidden width={12} /></a>}
        {" · "}
        <a className="link" href={r.legalSourceUrl} target="_blank" rel="noreferrer">PPQS {r.legalAsOf} <ExternalLink aria-hidden width={12} /></a>
      </p>
    </article>
  );
}

export function FertilizerView({ r }: { r: FertilizerReading }) {
  const { d, locale } = useI18n();
  const t = d.eye.fert;
  return (
    <article className="eye-card" aria-labelledby="eye-ans">
      <p className="eye-kicker">{t.kicker}</p>
      <h2 id="eye-ans" className="eye-h">{lt(r.product, locale)}</h2>
      {r.grade.length > 0 && <p className="eye-grade tnum" aria-label={t.grade}>{gradeLabel(r.grade)}</p>}
      {r.grade.length > 0 && r.gradeConfirmed && <p className="meta">{d.eye.labelSays.agreed}</p>}
      {r.readingsDiffer && (
        <Notice tone="warn" title={d.eye.labelSays.differ}>
          <ul className="eye-differ">{r.readingsDiffer.map((x) => <li key={x}>{x}</li>)}</ul>
          <p>{d.eye.labelSays.differHow}</p>
        </Notice>
      )}
      {r.grade.length > 0 && <section className="eye-sec">
        <h3>{r.packKg ? fill(t.inBag, "kg", r.packKg) : t.grade}</h3>
        <ul className="eye-nut">
          {r.grade.map((n) => (
            <li key={n.key}>
              <span>{t.nutrient[n.key]}</span>
              <Meter value={n.pct / 100} tone="ok" />
              <span className="tnum">{n.pct}%{r.packKg ? ` · ${fill(t.kgOf, "kg", nutrientKg(n.pct, r.packKg))}` : ""}</span>
            </li>
          ))}
        </ul>
        <p className="meta">{r.fcoGrade ? t.fco : t.notFco}</p>
      </section>}
      {r.grade.length === 0 && !r.readingsDiffer && <p className="meta">{t.noGrade}</p>}
      {r.roles.length > 0 && <section className="eye-sec"><h3>{t.does}</h3><ul className="eye-steps eye-steps-plain">{r.roles.map((x) => <li key={x.key}>{lt(x.text, locale)}</li>)}</ul></section>}
      {r.timing.length > 0 && <section className="eye-sec"><h3>{t.when}</h3><ul className="eye-steps eye-steps-plain">{r.timing.map((x, i) => <li key={i}>{lt(x, locale)}</li>)}</ul></section>}
      {!r.fcoGrade && r.labelSays && <LabelSaysView s={r.labelSays} />}
      <Notice tone="info" title={t.dose} />
      {r.printedMrpPaise !== null && <dl className="eye-facts"><div><dt>{t.mrp}</dt><dd className="tnum">{formatMoney(r.printedMrpPaise)}</dd></div></dl>}
    </article>
  );
}

/** What the pack label itself says, read by the vision model: never shown as a checked fact. */
function LabelSaysView({ s }: { s: LabelSays }) {
  const { d } = useI18n();
  const t = d.eye.labelSays;
  const rows = ([["product", s.product], ["type", s.type], ["uses", s.uses], ["maker", s.maker]] as const).filter(([, v]) => v);
  return (
    <section className="eye-sec">
      <h3>{t.title}</h3>
      <dl className="eye-facts">{rows.map(([k, v]) => <div key={k}><dt>{t[k]}</dt><dd>{v}</dd></div>)}</dl>
      <p className="meta">{t.note}</p>
    </section>
  );
}

export function UnclearView({ issues }: { issues: QualityIssue[] }) {
  const { d } = useI18n();
  return (
    <article className="eye-card" aria-labelledby="eye-ans">
      <h2 id="eye-ans" className="eye-h eye-h-sm">{d.eye.unclear.title}</h2>
      <ul className="eye-steps eye-steps-plain">{issues.map((i) => <li key={i}>{d.eye.unclear[i]}</li>)}</ul>
    </article>
  );
}

export function AskKind({ onPick, title, body }: { onPick: (k: EyeKind) => void; title: string; body: string }) {
  const { d } = useI18n();
  const kinds: EyeKind[] = ["leaf", "pesticide", "fertilizer"];
  return (
    <article className="eye-card" aria-labelledby="eye-ask">
      <h2 id="eye-ask" className="eye-h eye-h-sm">{title}</h2>
      <p className="meta">{body}</p>
      <div className="eye-pick">
        {kinds.map((k) => <button key={k} type="button" className="btn btn-secondary" onClick={() => onPick(k)}>{d.eye.ask[k]}</button>)}
      </div>
    </article>
  );
}
