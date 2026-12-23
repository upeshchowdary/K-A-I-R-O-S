"use client";
/**
 * Twelve months on one field: the crop in it, what can go in now, the next crop, and what to plan.
 * Positions are dates, so the ribbon is a true calendar, not decoration. Items in a lane are packed
 * into as few rows as possible without their labels touching.
 */
import { formatShort } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { CROPS } from "@/lib/grow/crops";
import { addDays, daysBetween, harvestWindow } from "@/lib/grow/engine";
import type { Advice } from "@/lib/grow/types";

const SPAN = 365;
/** rough label width as a share of the track (track is ~640 px wide on desktop) */
const LABEL_PCT_PER_CHAR = 1.05;
type Item = { from: string; to?: string; label: string; tone: "field" | "now" | "plan" | "later" };
type Placed = Item & { left: number; width: number; row: number };

function pack(items: Item[], pos: (iso: string) => number, maxRows = 4): Placed[] {
  const rowsEnd: number[] = [];
  const out: Placed[] = [];
  for (const it of [...items].sort((a, b) => a.from.localeCompare(b.from))) {
    const left = pos(it.from);
    const width = it.to ? Math.max(0.8, pos(it.to) - left) : 0;
    // a bar wide enough holds its own label; otherwise the label sits after the bar or dot
    const labelPct = it.label.length * LABEL_PCT_PER_CHAR + 3;
    const end = left + Math.max(width, width > labelPct ? 0 : width + labelPct);
    let row = rowsEnd.findIndex((e) => e + 1 < left);
    if (row === -1) { if (rowsEnd.length >= maxRows) continue; row = rowsEnd.length; rowsEnd.push(end); } else rowsEnd[row] = end;
    out.push({ ...it, left, width, row });
  }
  return out;
}

export function YearRibbon({ advice, today }: { advice: Advice; today: string }) {
  const { d, locale } = useI18n();
  const t = d.grow;
  const start = `${today.slice(0, 8)}01`;
  const end = addDays(start, SPAN);
  const pos = (iso: string) => Math.max(0, Math.min(100, (daysBetween(start, iso) / SPAN) * 100));
  const f = advice.facts;

  const field: Item[] = [];
  if (f.state.kind === "crop") {
    const hw = harvestWindow(f);
    field.push({ from: f.state.plantedOn < start ? start : f.state.plantedOn, to: hw ? hw[1] : end, label: lt(CROPS[f.state.crop].name, locale), tone: "field" });
  }
  const top = advice.plant[0];
  const lanes: { key: keyof typeof t.lanes; items: Item[] }[] = [
    { key: "field", items: field },
    { key: "now", items: advice.now.slice(0, 4).map((s) => ({ from: today, to: s.when.kind === "now" && s.when.until ? s.when.until : undefined, label: lt(s.practice.title, locale), tone: "now" as const })) },
    { key: "plan", items: top ? [{ from: top.sowFrom, to: top.harvestBy[1], label: lt(CROPS[top.crop].name, locale), tone: "plan" as const }] : [] },
    { key: "later", items: advice.later.filter((s) => "from" in s.when && s.when.from < end).map((s) => ({ from: (s.when as { from: string }).from, label: lt(s.practice.title, locale), tone: "later" as const })) },
  ];

  const months = Array.from({ length: 12 }, (_, i) => {
    const m = new Date(Date.UTC(+start.slice(0, 4), +start.slice(5, 7) - 1 + i, 1));
    return { iso: m.toISOString().slice(0, 10), label: new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" }).format(m) };
  });

  return (
    <figure className="yr" aria-label={t.year}>
      <figcaption className="yr-cap label">{t.year}</figcaption>
      <div className="yr-grid">
        <div className="yr-months" aria-hidden>
          {months.map((m) => <span key={m.iso} style={{ left: `${pos(m.iso)}%` }}>{m.label}</span>)}
        </div>
        {lanes.filter((l) => l.items.length).map((lane) => {
          const placed = pack(lane.items, pos);
          const rows = Math.max(1, ...placed.map((p) => p.row + 1));
          return (
            <div key={lane.key} className="yr-lane">
              <span className="yr-lname meta">{t.lanes[lane.key]}</span>
              <ul className="yr-track" style={{ height: rows * 28 }}>
                {placed.map((b, i) => {
                  const inside = b.width > b.label.length * LABEL_PCT_PER_CHAR + 3;
                  const title = `${b.label}: ${formatShort(b.from, locale)}${b.to ? ` – ${formatShort(b.to, locale)}` : ""}`;
                  return (
                    <li key={i} className="yr-item" data-tone={b.tone} data-inside={inside || undefined} style={{ left: `${b.left}%`, width: b.to ? `${b.width}%` : 0, top: b.row * 28 }} title={title}>
                      {b.to ? <span className="yr-bar" aria-hidden>{inside && <span className="yr-l">{b.label}</span>}</span> : <span className="yr-dot" aria-hidden />}
                      {!inside && <span className="yr-l">{b.label}</span>}
                      <span className="sr-only">{title}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        <span className="yr-today" style={{ left: `calc(var(--yr-name) + (100% - var(--yr-name)) * ${pos(today) / 100})` }}><span className="meta">{t.today}</span></span>
      </div>
    </figure>
  );
}
