"use client";
/** Every field in one line: what grows there, how green it has been from above, the last thing measured, the next thing to do. */
import Link from "next/link";
import { useNow } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { Card } from "../ui";
import { dayTag, fill, shortDay } from "../words";
import { useFieldRows } from "./data";
import s from "./board.module.css";

export function Fields({ className }: { className?: string }) {
  const { d } = useI18n();
  const t = d.inside.today;
  const rows = useFieldRows();
  const now = useNow().getTime();
  return (
    <Card id="fields" className={className} title={t.fields}>
      <div className={s.scroll}>
        <table className={s.fields}>
          <thead><tr><th scope="col">{t.colField}</th><th scope="col">{t.colCrop}</th><th scope="col">{t.colGreen}</th><th scope="col">{t.colLast}</th><th scope="col">{t.colNext}</th></tr></thead>
          <tbody>{rows.map((f) => (
            <tr key={f.id}>
              <th scope="row"><Link href={`/app/farm/fields/${f.id}`}>{f.name}</Link><small>{fill(t.acre, { n: f.acres })}</small></th>
              <td data-as={t.colCrop}>{f.crop ? <>{f.crop}<small>{f.stage === "mature" ? t.ripe : f.day != null ? fill(t.cropDay, { n: f.day }) : ""}</small></> : t.resting}</td>
              <td data-as={t.colGreen}><Green seen={f.seen} words={{ up: t.greener, one: t.onePicture, cloud: t.cloud, none: t.noPicture }} /></td>
              <td data-as={t.colLast}>{f.last ? <>{f.last.value}<small>{t.readings[f.last.kind] ?? f.last.kind}</small></> : <span className={s.none}>{t.notRecorded}</span>}</td>
              <td data-as={t.colNext}>{f.next ? <>{d.inside.jobs[f.next.id]?.short ?? f.next.title}<small>{dayTag(f.next.when, now)}</small></> : <span className={s.none}>{t.nothing}</span>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Card>
  );
}

/** Greenness from above, 0 to 1 on every row, so the rows can be compared. A cloudy pass is said, not drawn. */
function Green({ seen, words }: { seen: { day: string; value: number | null }[]; words: Record<"up" | "one" | "cloud" | "none", string> }) {
  const ok = seen.filter((x) => x.value != null) as { day: string; value: number }[];
  const cloudy = seen.at(-1)?.value == null && seen.length > 0;
  if (!ok.length) return <span className={s.none}>{words.none}</span>;
  const y = (v: number) => 30 - v * 40;
  const x = (i: number) => 5 + (ok.length > 1 ? (i / (ok.length - 1)) * 62 : 62);
  const last = ok.at(-1)!;
  return (
    <span className={s.green}>
      {ok.length > 1 && <svg width="74" height="32" aria-hidden="true"><path d={ok.map((p, i) => `${i ? "L" : "M"}${x(i)} ${y(p.value)}`).join("")} fill="none" stroke="var(--green)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /><circle cx={x(ok.length - 1)} cy={y(last.value)} r="4" fill="var(--green)" /></svg>}
      <span>{cloudy ? words.cloud : ok.length > 1 && last.value > ok[0]!.value ? words.up : words.one}<small>{shortDay(last.day)}</small></span>
    </span>
  );
}
