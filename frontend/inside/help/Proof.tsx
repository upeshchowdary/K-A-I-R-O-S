"use client";
/** The steps of proof. On the list every practice is one line standing on its step; on a practice the stairs are filled up to where it stands. */
import { Flag } from "lucide-react";
import type { CSSProperties } from "react";
import { Legend, useSeen } from "@/inside/kit";
import type { Card } from "@/lib/data/knowledge";
import { useI18n } from "@/lib/i18n";
import { LADDER, rung } from "@/lib/knowledge/ladder";
import type { Strength } from "@/lib/knowledge/types";
import { fill } from "../words";
import s from "./know.module.css";

/** weakest first, the way a person climbs */
const STEPS = [...LADDER].reverse();

/** Five rising lines, filled to the step: the small form, always with its name beside it. */
export function Proof({ s: at, quiet }: { s: Strength; quiet?: boolean }) {
  const { d } = useI18n();
  const t = d.inside.help.know;
  const n = rung(at);
  return <span className={s.proof} data-quiet={quiet || undefined}><span aria-hidden="true">{STEPS.map((x, i) => <i key={x} data-on={i < n || undefined} style={{ "--n": i + 1 } as CSSProperties} />)}</span>{t.strength[at]}<span className="sr">. {fill(t.stepAt, { name: t.strength[at], n })}</span></span>;
}

const kindOf = (c: Card) => (c.p.verdict === "weak" ? "claim" : c.fit.level === "not-grown" ? "other" : "mine");

export function Stairs({ cards, on, set }: { cards: Card[]; on: Strength | "all"; set: (x: Strength | "all") => void }) {
  const { d } = useI18n();
  const t = d.inside.help.know;
  const [ref, seen] = useSeen();
  const order = { mine: 0, other: 1, claim: 2 };
  return (
    <section ref={ref} className={s.stairs} data-seen={seen || undefined} aria-labelledby="stairs">
      <h2 id="stairs">{t.steps}</h2><p>{t.stepsNote}</p>
      <div className={s.flight} role="group" aria-label={t.steps}>
        {STEPS.map((x, i) => {
          const mine = cards.filter((c) => c.p.strength === x).sort((a, b) => order[kindOf(a)] - order[kindOf(b)]);
          return (
            <button key={x} type="button" aria-pressed={on === x} disabled={!mine.length} onClick={() => set(on === x ? "all" : x)} style={{ "--n": i + 1 } as CSSProperties}>
              <span className={s.stand} aria-hidden="true">{mine.map((c, k) => <i key={c.p.id} data-k={kindOf(c)} style={{ "--k": k + i * 3 } as CSSProperties} />)}</span>
              <span className={s.block} aria-hidden="true"><b>{mine.length}</b></span>
              <small>{t.strength[x]}<span className="sr">{fill(t.stepCount, { name: "", n: mine.length, step: i + 1 })}</span></small>
            </button>
          );
        })}
      </div>
      <Legend items={[{ name: t.key.mine, tone: "#157a4c", kind: "box" }, { name: t.key.other, tone: "#a9bbb1", kind: "box" }, ...(cards.some((c) => c.p.verdict === "weak") ? [{ name: t.key.claim, tone: "#c0432a", kind: "box" as const }] : [])]} />
    </section>
  );
}

/** Where one practice stands, and in words what that step means. */
export function Standing({ at, why, children }: { at: Strength; why: React.ReactNode; children?: React.ReactNode }) {
  const { d } = useI18n();
  const t = d.inside.help.know;
  const [ref, seen] = useSeen();
  const n = rung(at);
  return (
    <section ref={ref} className={s.stairs} data-one="" data-seen={seen || undefined} aria-labelledby="stairs">
      <h2 id="stairs">{t.steps}</h2><p>{t.stepsMine}</p>
      <ol className={s.flight} aria-label={fill(t.stepAt, { name: t.strength[at], n })}>
        {STEPS.map((x, i) => <li key={x} data-on={i < n || undefined} data-here={i === n - 1 || undefined} style={{ "--n": i + 1 } as CSSProperties}>{i === n - 1 && <span className={s.flag}><Flag size={13} strokeWidth={2.4} aria-hidden="true" />{t.here}</span>}<span className={s.block} /><small>{t.strength[x]}</small></li>)}
      </ol>
      <div className={s.whyStep}><strong>{t.strength[at]}</strong><p>{t.rules[at]}</p>{why}</div>
      {children}
    </section>
  );
}
