"use client";
/** The crop in the field: day of its life, where it is in its stages, what comes next and what to watch. */
import { useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { formatShort } from "@/lib/format";
import { CROPS } from "@/lib/grow/crops";
import type { CropNow } from "@/lib/grow/types";
import { Reasons } from "./GrowCard";

const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));

export function CropNowCard({ c, today }: { c: CropNow; today: string }) {
  const { d, locale } = useI18n();
  const t = d.grow.cropNow;
  const start = Date.parse(c.cal.start), len = c.cal.days * 86_400_000;
  const pos = (iso: string) => Math.max(0, Math.min(100, ((Date.parse(iso) - start) / len) * 100));
  const segs = c.cal.stageEnds
    ? ([["ini", c.cal.start, c.cal.stageEnds.ini], ["dev", c.cal.stageEnds.ini, c.cal.stageEnds.dev], ["mid", c.cal.stageEnds.dev, c.cal.stageEnds.mid], ["late", c.cal.stageEnds.mid, c.cal.end]] as const)
    : ([["mid", c.cal.start, c.cal.end]] as const);
  const name = lt(CROPS[c.crop].name, locale);
  return (
    <section className="gn" aria-labelledby="gn-h">
      <div className="gn-top">
        <h2 id="gn-h" className="gw-sh">{t.title}</h2>
        <span className="gn-stage" data-s={c.stage}>{t.stage[c.stage]}</span>
      </div>
      <p className="meta tnum">{fill(c.variety ? t.dayVariety : t.day, { crop: name, variety: c.variety ?? "", day: Math.max(0, c.day), days: c.cal.days, end: formatShort(c.cal.end, locale) })}</p>
      <div className="gn-strip" role="img" aria-label={fill(t.stripLabel, { crop: name, day: Math.max(0, c.day), days: c.cal.days })}>
        {segs.map(([k, a, b]) => <span key={k} className="gn-seg" data-k={k} style={{ left: `${pos(a)}%`, width: `${pos(b) - pos(a)}%` }} />)}
        {c.cal.critical.map((x) => <span key={x.name} className="gn-crit" style={{ left: `${pos(x.from)}%`, width: `${Math.max(1, pos(x.to) - pos(x.from))}%` }} title={x.name} />)}
        {c.cal.flowering && <span className="gn-flower" style={{ left: `${pos(c.cal.flowering.from)}%`, width: `${Math.max(1, pos(c.cal.flowering.to) - pos(c.cal.flowering.from))}%` }} />}
        <span className="gn-today" style={{ left: `${pos(today)}%` }}><span>{d.grow.today}</span></span>
      </div>
      <p className="gn-legend meta">
        <span><i data-k="grow" />{t.legend.stages}</span>
        {c.cal.flowering && <span><i data-k="flower" />{t.legend.flowering}</span>}
        {c.cal.critical.length > 0 && <span><i data-k="crit" />{t.legend.critical}</span>}
      </p>
      {c.next && (
        <p className="gn-next">
          <strong>{fill(t.next, { name: c.next.name, from: formatShort(c.next.from, locale), to: formatShort(c.next.to, locale) })}</strong>
          <span>{c.next.why}</span>
        </p>
      )}
      {c.water && c.water.needMm > 0 && <p className="gn-water">{fill(t.water, { n: c.water.needMm, dry: c.water.needDryMm })}</p>}
      {c.water && c.water.needMm === 0 && <p className="gn-water">{t.waterNone}</p>}
      <Reasons items={[...c.outlook, ...c.risks]} />
    </section>
  );
}
