"use client";
import Link from "next/link";
import { useId, useMemo } from "react";
import { useCatalog } from "@/lib/data";
import type { CropStage } from "@/lib/demo/types";

type Ring = readonly (readonly number[])[];
export interface PlanField { id: string; name: string; note: string; stage: CropStage }

/** flat field tone and planting-row colour per stage: greens while growing, straw at maturity, stubble, bare ground */
const CROP: Record<string, [string, string]> = {
  nursery: ["#bfe3cd", "#0d7a42"], transplanting: ["#d3ecdc", "#2f8a57"], sown: ["#efefed", "#8a8c88"], tillering: ["#9fd4b4", "#0a6638"],
  panicle: ["#8cc9a4", "#08532b"], flowering: ["#93cca9", "#08532b"], "grain-fill": ["#d3dcb4", "#5f6d32"], mature: ["#e6dcb8", "#8f7d43"],
  harvested: ["#ece8dc", "#a9a18a"], fallow: ["#f3f3f1", "#b9bab6"],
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
          const [ground, row] = CROP[s] ?? CROP.fallow!;
          return (
            <pattern key={s} id={`${uid}-${s}`} width="1.5" height="1.5" patternUnits="userSpaceOnUse" patternTransform="rotate(-4)">
              <rect width="1.5" height="1.5" fill={ground} />
              <path d="M.75 0 V1.5" stroke={row} strokeOpacity={0.4} strokeWidth={0.2} />
            </pattern>
          );
        })}
      </defs>
      <rect x={x0 - 200} y={y0 - 200} width={900} height={900} fill="var(--fplan-ground, #fff)" />
      {CONTEXT_PLOTS.map((p) => <polygon key={p.id} points={(p.localRing as Ring).map((q) => `${q[1]},${-q[0]!}`).join(" ")} className="fplan-ctx" />)}
      <rect x={x0 - 200} y={-2.9} width={900} height={2.6} className="fplan-canal" />
      <path d={`M${x0 - 200} -1.6 H${x1 + 200}`} className="fplan-flow" />
      {mapped.map((f) => {
        const words = f.name.split(" ");
        const w = f.x1 - f.x0, longest = Math.max(...words.map((t) => t.length));
        const fit = (n: number) => (w - 6) / (n * 0.55);
        const oneLine = fit(f.name.length) > 2.6;
        const size = Math.min(4.6, oneLine ? fit(f.name.length) : fit(longest));
        const lines = oneLine ? [f.name] : words;
        const lx = f.x0 + 2.2, ly = f.y0 + 2.2;
        const bw = Math.max(...lines.map((t) => t.length)) * size * 0.55 + size * 1.4, bh = lines.length * size * 1.08 + size * 0.7;
        return (
          <Link key={f.id} href={`/app/farm/fields/${f.id}`} className="fplan-f" data-on={selected === f.id || undefined} aria-label={`${f.name}. ${f.note}`}
            onMouseEnter={() => onHover(f.id)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(f.id)} onBlur={() => onHover(null)}>
            <polygon points={f.pts} fill={`url(#${uid}-${f.stage})`} className="fplan-crop" />
            <g aria-hidden className="fplan-tag">
              <rect x={lx} y={ly} width={bw} height={bh} rx={Math.min(bh / 2, size * 0.9)} />
              <text fontSize={size}>
                {lines.map((t, i) => <tspan key={t} x={lx + size * 0.7} y={ly + size * 0.35 + size * 1.08 * (i + 1) - size * 0.16}>{t}</tspan>)}
              </text>
            </g>
          </Link>
        );
      })}
    </svg>
  );
}
