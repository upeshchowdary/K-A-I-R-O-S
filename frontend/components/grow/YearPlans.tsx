"use client";
/** Two or three crop sequences over the next twelve months, drawn to scale on one calendar. */
import { useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { formatMoney, formatShort, rupees } from "@/lib/format";
import { CROPS } from "@/lib/grow/crops";
import type { YearPlan } from "@/lib/grow/sequence";

const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));
const DAY = 86_400_000;

export function YearPlans({ plans, growing }: { plans: YearPlan[]; growing: boolean }) {
  const { d, locale } = useI18n();
  const t = d.grow.yearPlan;
  const start = Math.min(...plans.map((p) => Date.parse(p.steps[0]!.sowFrom) - p.steps[0]!.fallowDays * DAY));
  const end = start + 365 * DAY;
  const pos = (iso: string) => Math.max(0, Math.min(100, ((Date.parse(iso) - start) / (end - start)) * 100));
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = new Date(start); m.setUTCDate(1); m.setUTCMonth(m.getUTCMonth() + i + 1);
    return { iso: m.toISOString().slice(0, 10), label: new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" }).format(m) };
  }).filter((m) => Date.parse(m.iso) < end);
  return (
    <section aria-labelledby="gy-h" className="gy">
      <h2 id="gy-h" className="gw-sh">{growing ? t.titleAfter : t.title}</h2>
      <p className="meta gw-sub">{t.sub}</p>
      <div className="gy-months" aria-hidden>{months.map((m) => <span key={m.iso} style={{ left: `${pos(m.iso)}%` }}>{m.label}</span>)}</div>
      <ol className="gy-list">
        {plans.map((p, i) => (
          <li key={i} className="gy-plan" data-best={i === 0 || undefined}>
            <div className="gy-head">
              <h3 className="gw-title">{p.steps.map((s) => lt(CROPS[s.crop].name, locale).replace(/\s*\(.*\)$/, "")).join(" → ")}</h3>
              {i === 0 && <span className="gw-when" data-kind="now">{t.best}</span>}
            </div>
            <div className="gy-track" role="img" aria-label={p.steps.map((s) => `${lt(CROPS[s.crop].name, locale)}: ${fill(t.sow, { date: formatShort(s.sowFrom, locale) })} to ${formatShort(s.harvestBy[1], locale)}`).join("; ")}>
              {p.steps.map((s, k) => (
                <span key={k} className="gy-bar" data-n={k} style={{ left: `${pos(s.sowFrom)}%`, width: `${Math.max(2, pos(s.harvestBy[1]) - pos(s.sowFrom))}%` }}>
                  <span className="gy-l">{lt(CROPS[s.crop].name, locale).replace(/\s*\(.*\)$/, "")}</span>
                </span>
              ))}
            </div>
            <p className="meta tnum gy-dates">
              {p.steps.map((s) => `${fill(t.sow, { date: formatShort(s.sowFrom, locale) })}${s.fallowDays >= 14 ? ` (${fill(t.fallow, { n: s.fallowDays })})` : ""}`).join(" · ")}
            </p>
            <ul className="gw-list">{p.why.map((w, k) => <li key={k}>{lt(w, locale)}</li>)}</ul>
            <p className="meta">{p.irrigationMm != null ? fill(t.irrigation, { n: p.irrigationMm }) : t.irrigationUnknown}</p>
            {p.marginA2flRs != null && <p className="meta tnum">{fill(d.grow.money.year, { n: formatMoney(rupees(p.marginA2flRs), locale) })}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}
