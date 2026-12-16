"use client";
import Link from "next/link";
import { useId, useMemo } from "react";
import { useCatalog } from "@/lib/data";
import type { CropStage } from "@/lib/demo/types";

type Ring = readonly (readonly number[])[];
export interface PlanField { id: string; name: string; note: string; stage: CropStage }

/** ground and crop colour per stage: standing water and green tillers, gold grain, straw stubble, bare soil */
const CROP: Record<string, [string, string, number]> = {
  nursery: ["#2f7f5c", "#b9e07a", 1], transplanting: ["#3b8fa0", "#b9e07a", 0.7], sown: ["#6d5a3a", "#b9cf8f", 0.6], tillering: ["#3f9a5a", "#bdea7d", 1.25],
  panicle: ["#4a9a4a", "#d3ec7a", 1.35], flowering: ["#6ea646", "#eaf2a0", 1.35], "grain-fill": ["#b59a2c", "#f3e07c", 1.4], mature: ["#dd9f17", "#ffe08a", 1.5],
  harvested: ["#b98f5e", "#ecd2a6", 0.55], fallow: ["#8a6a4c", "#b59675", 0.4],
};

/** The farm as it lies on the ground: true field outlines, planted row by row, each one a way into its page. */
export function FarmPlan({ fields, selected, onHover, label }: { fields: PlanField[]; selected: string | null; onHover: (id: string | null) => void; label: string }) {
  const { FIELD_GEOMETRY, CONTEXT_PLOTS } = useCatalog();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const mapped = useMemo(() => fields.filter((f) => f.id in FIELD_GEOMETRY).map((f) => {
    const ring = FIELD_GEOMETRY[f.id as keyof typeof FIELD_GEOMETRY].localRing as Ring;
    const xs = ring.map((p) => p[1]!), ys = ring.map((p) => -p[0]!);
    return { ...f, pts: ring.map((p) => `${p[1]!.toFixed(2)},${(-p[0]!).toFixed(2)}`).join(" "), x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  }), [fields, FIELD_GEOMETRY]);
  if (!mapped.length) return null;
  const x0 = Math.min(...mapped.map((f) => f.x0)) - 10, x1 = Math.max(...mapped.map((f) => f.x1)) + 10, y0 = Math.min(...mapped.map((f) => f.y0)) - 7, y1 = Math.max(...mapped.map((f) => f.y1)) + 7;
  const stages = [...new Set(mapped.map((f) => f.stage))];

  return (
    <svg className="fplan" viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} preserveAspectRatio="xMidYMid meet" role="group" aria-label={label}>
      <defs>
        {stages.map((s) => {
          const [soil, crop, d] = CROP[s] ?? CROP.fallow!;
          return (
            <pattern key={s} id={`${uid}-${s}`} width="2.4" height="1.7" patternUnits="userSpaceOnUse" patternTransform="rotate(-4) scale(1.55)">
              <rect width="2.4" height="1.7" fill={soil} />
              <path d={`M.6 1.35 q-.1 -.5 -.34 -${0.6 * d} M.6 1.35 q0 -.5 .02 -${0.74 * d} M.6 1.35 q.1 -.5 .36 -${0.58 * d} M1.8 .95 q-.1 -.4 -.3 -${0.52 * d} M1.8 .95 q.08 -.4 .3 -${0.54 * d}`} stroke={crop} strokeWidth={0.13 + d * 0.05} strokeLinecap="round" fill="none" />
            </pattern>
          );
        })}
      </defs>
      <rect x={x0 - 200} y={y0 - 200} width={900} height={900} fill="var(--g2)" />
      {CONTEXT_PLOTS.map((p) => <polygon key={p.id} points={(p.localRing as Ring).map((q) => `${q[1]},${-q[0]!}`).join(" ")} fill="var(--g0)" stroke="var(--g2)" strokeWidth={0.9} />)}
      <rect x={x0 - 200} y={-2.9} width={900} height={2.6} fill="#3d9fbb" />
      <path d={`M${x0 - 200} -1.6 H${x1 + 200}`} className="fplan-flow" />
      {mapped.map((f) => {
        const words = f.name.split(" ");
        const w = f.x1 - f.x0, longest = Math.max(...words.map((t) => t.length));
        const oneLine = w / (f.name.length * 0.56) > 3.6;
        const size = Math.min(6.4, oneLine ? w / (f.name.length * 0.56) : (w - 2.4) / (longest * 0.56));
        const lines = oneLine ? [f.name] : words;
        const cx = f.x0 + 1.8;
        return (
          <Link key={f.id} href={`/app/farm/fields/${f.id}`} className="fplan-f" data-on={selected === f.id || undefined} aria-label={`${f.name}. ${f.note}`}
            onMouseEnter={() => onHover(f.id)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(f.id)} onBlur={() => onHover(null)}>
            <polygon points={f.pts} fill={`url(#${uid}-${f.stage})`} className="fplan-crop" />
            <text className="fplan-t" fontSize={size} aria-hidden>
              {lines.map((t, i) => <tspan key={t} x={cx} y={f.y0 + 1.5 + size * 0.9 * (i + 1)}>{t}</tspan>)}
            </text>
          </Link>
        );
      })}
    </svg>
  );
}
