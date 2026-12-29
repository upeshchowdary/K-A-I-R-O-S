"use client";
/** Money as a field in rows. Every plant is worth the same: what the farmer keeps stands green, what was spent is cut to stubble. Each part of the season has its own strip of ground with its name on it. */
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Tip, useSize } from "../charts/kit";
import { useSeen } from "../kit";
import { countLines } from "./sums";
import s from "./field.module.css";

export interface Plot { id: string; name: string; value: number; /** the part that has really happened; the rest is planned and drawn pale */ sure: number; look: "kept" | "gone" | "short" }
export const PER_ROW = { wide: 50, phone: 25 };
const CUT = 0.44;

export function LineField({ plots, unit, on, set, tip, label }: { plots: Plot[]; unit: number; on: string | null; set: (id: string | null) => void; tip: (id: string) => ReactNode; label: string }) {
  const [ref, w] = useSize();
  const [box, seen] = useSeen();
  const [over, setOver] = useState<{ id: string; x: number; y: number } | null>(null);
  const wide = w >= 560, per = wide ? PER_ROW.wide : PER_ROW.phone;
  const lines = useMemo(() => {
    const n = countLines(plots, unit);
    return plots.flatMap((p, b) => Array.from({ length: Math.max(0, n[b]!) }, (_, k) => ({ key: `${p.id}-${p.look}-${k}`, id: p.id, name: p.name, look: p.look, sure: (k + 0.5) * unit <= p.sure })));
  }, [plots, unit]);
  const rows = Math.max(1, Math.ceil(lines.length / per));
  const high = wide ? Math.min(150, Math.max(92, 300 / rows)) : rows > 5 ? 58 : 68, foot = 23, tall = high - foot - (wide ? 14 : 10);
  const pitch = Math.max(1, w / per);
  // a row that is all stubble needs no headroom
  const ends = Array.from({ length: rows }, (_, r) => (lines.slice(r * per, (r + 1) * per).some((l) => l.look === "kept") ? high : tall * CUT + foot + 10)).reduce<number[]>((a, h) => [...a, (a.at(-1) ?? 0) + h], []);
  const at = (i: number) => ({ x: (i % per) * pitch + pitch / 2, y: ends[Math.floor(i / per)]! - foot });
  // the ground of one part in one row
  const strips: { key: string; id: string; name: string; look: string; first: boolean; from: number; to: number }[] = [];
  lines.forEach((l, i) => { const p = strips.at(-1); if (p && p.id === l.id && p.look === l.look && i % per) p.to = i; else strips.push({ key: `${l.id}-${l.look}-${Math.floor(i / per)}`, id: l.id, name: l.name, look: l.look, first: !strips.some((x) => x.id === l.id && x.look === l.look && (x.to - x.from + 1) * pitch > l.name.length * 7), from: i, to: i }); });
  const near = (e: React.PointerEvent<HTMLElement>) => { const r = e.currentTarget.getBoundingClientRect(), i = ends.findIndex((y) => e.clientY - r.top <= y) * per + Math.min(per - 1, Math.max(0, Math.floor((e.clientX - r.left) / pitch))); return lines[i] ? i : null; };
  const chosen = over?.id ?? on;
  const thick = Math.min(4, pitch * 0.26);
  return (
    <div ref={box as never} className={s.field} data-seen={seen || undefined}>
      <div ref={ref} role="img" aria-label={label} style={{ height: ends.at(-1)! }}
        onPointerMove={(e) => { if (e.pointerType === "touch") return; const i = near(e); setOver(i === null ? null : { id: lines[i]!.id, ...at(i) }); }} onPointerLeave={() => setOver(null)}
        onPointerUp={(e) => { const i = near(e); const id = i === null ? null : lines[i]!.id; set(id === on ? null : id); }}>
        {w > 0 && (
          <svg aria-hidden="true" width={w} height={ends.at(-1)!}>
            {strips.map((g) => { const a = at(g.from), b = at(g.to), width = b.x - a.x + pitch; return (
              <g key={g.key} className={s.strip} data-off={(chosen !== null && chosen !== g.id) || undefined}>
                <line x1={a.x - pitch / 2 + 2} x2={b.x + pitch / 2 - 2} y1={a.y + 2} y2={a.y + 2} data-look={g.look} />
                {g.first && width > g.name.length * 6.2 && <text x={a.x - pitch / 2 + 2} y={a.y + 18}>{g.name}</text>}
              </g>); })}
            {lines.map((l, i) => { const p = at(i), h = l.look === "kept" ? tall : tall * CUT, lean = i % 2 ? 1 : -1, r = pitch * 0.36; return (
              <g key={l.key} className={s.line} data-look={l.look} data-plan={!l.sure || undefined} data-off={(chosen !== null && chosen !== l.id) || undefined} style={{ transform: `translate(${p.x.toFixed(1)}px, ${p.y}px)`, "--i": i } as CSSProperties}>
                <g className={s.grow}><line y1={0} y2={-h} strokeWidth={thick} />{l.look === "kept" && <path d={`M0 ${-h * 0.3}Q${-lean * r * 0.2} ${-h * 0.52} ${-lean * r} ${-h * 0.62}M0 ${-h * 0.5}Q${lean * r * 0.2} ${-h * 0.72} ${lean * r} ${-h * 0.82}`} strokeWidth={thick * 0.62} />}</g>
              </g>); })}
          </svg>
        )}
        {over && <Tip x={over.x} y={Math.max(0, over.y - tall - 8)} width={w}>{tip(over.id)}</Tip>}
      </div>
    </div>
  );
}
