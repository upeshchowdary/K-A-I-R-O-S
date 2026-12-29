"use client";
/** A crop's whole life as counted lines, one a day: what is gone, when it flowers, when it must not dry out and when it is cut. */
import type { CSSProperties } from "react";
import { daysTo, useToday } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { fill, shortDay } from "../words";
import type { Patch } from "./data";
import { useSay } from "./words";
import s from "./field.module.css";

export function Life({ p }: { p: Patch }) {
  const { t } = useSay();
  const mown = useI18n().d.inside.land.sign.mown, today = useToday();
  const c = p.life;
  if (!c || p.day === null) return null;
  const n = c.days, day = Math.max(0, Math.min(n, p.day)), at = (iso: string) => Math.max(0, Math.min(100, (daysTo(c.start, iso) / n) * 100));
  const thirst = c.critical[0] && c.critical[0].to >= today ? c.critical[0] : null, flower = c.flowering && c.flowering.to >= today ? c.flowering : null;
  const days = { flower: flower && fill(t.life.flower, { a: shortDay(flower.from), b: shortDay(flower.to) }), thirst: thirst && fill(t.life.thirst, { a: shortDay(thirst.from), b: shortDay(thirst.to) }) };
  const cut = p.mown ? fill(mown, { day: shortDay(p.last!.date) }) : p.day >= n ? t.life.cutNow : fill(t.life.cut, { day: shortDay(c.end) });
  return (
    <div className={s.life} style={{ "--n": n } as CSSProperties}>
      <div className={s.lifeTop} aria-hidden="true"><b style={{ left: `${(day / n) * 100}%` }} data-end={day / n > 0.9 || undefined}>{fill(t.life.today, { n: p.day })}</b></div>
      <div className={s.lines} aria-hidden="true"><i className={s.ahead} />{flower && <i className={s.flower} style={{ left: `${at(flower.from)}%`, width: `${at(flower.to) - at(flower.from)}%` }} />}<i className={s.gone} data-ripe={p.state === "ready" || undefined} style={{ width: `${(day / n) * 100}%` }} /></div>
      {thirst && <span className={s.thirst} aria-hidden="true" style={{ left: `${at(thirst.from)}%`, width: `${at(thirst.to) - at(thirst.from)}%` }} />}
      <ul className={s.lifeWords}><li>{fill(t.home.planted, { day: shortDay(c.start) })}</li>{days.thirst && <li data-kind="thirst">{days.thirst}</li>}{days.flower && <li data-kind="flower">{days.flower}</li>}<li data-kind="cut">{cut}</li></ul>
    </div>
  );
}
