"use client";
/** Seven days on one shared scale, so a cool night or a wet day is seen before it is read. */
import { useNow } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { Card, Pill } from "../ui";
import { dayTag, fill } from "../words";
import { useWeekAhead } from "./data";
import s from "./board.module.css";

export function Week({ className }: { className?: string }) {
  const { d } = useI18n();
  const t = d.inside.today;
  const { days, status, reload } = useWeekAhead();
  const now = useNow().getTime();
  const lo = Math.min(...days.map((x) => x.tMin));
  const hi = Math.max(...days.map((x) => x.tMax));
  const at = (v: number) => ((v - lo) / Math.max(1, hi - lo)) * 100;
  const wet = days.filter((x) => (x.rainMm ?? 0) >= 1);
  return (
    <Card id="ahead" className={className} title={t.ahead}>
      {!days.length ? <div className={s.wait}><p>{status === "error" ? t.weatherFail : t.weatherWait}</p>{status === "error" && <Pill quiet onClick={reload}>{t.again}</Pill>}</div> : (
        <>
          <p className={s.say}>{wet.length ? fill(wet.some((x) => x.rainMm! >= 10) ? t.wet : t.shower, { day: dayTag(Date.parse(wet[0]!.date + "T06:00:00+05:30"), now) }) : t.dry}</p>
          <ul className={s.week}>
            {days.map((x) => (
              <li key={x.date}>
                <span>{dayTag(Date.parse(x.date + "T06:00:00+05:30"), now)}</span>
                <span className={s.rain} data-wet={(x.rainMm ?? 0) >= 1 || undefined}>{(x.rainMm ?? 0) >= 1 ? `${Math.round(x.rainMm!)} mm` : t.dryDay}</span>
                <span className="num">{Math.round(x.tMin)}°</span>
                <span className={s.range} aria-hidden="true"><i style={{ left: `${at(x.tMin)}%`, right: `${100 - at(x.tMax)}%` }} /></span>
                <span className="num">{Math.round(x.tMax)}°</span>
              </li>
            ))}
          </ul>
          <p className={s.src}>{t.weatherFrom}</p>
        </>
      )}
    </Card>
  );
}
