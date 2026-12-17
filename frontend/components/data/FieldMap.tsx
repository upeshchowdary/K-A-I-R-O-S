"use client";
/**
 * Accessible SVG field map built from the Blender world geometry (geo.generated.ts).
 * Used as Today/Farm thumbnail, field selector and the no-WebGL fallback for Maps.
 * Local metres: +x north, +y east → screen: right = east, up = north.
 */
import { useMemo } from "react";
import { useCatalog, catalog } from "@/lib/data";

type Ring = readonly (readonly number[])[];
export type FieldFill = { fill: string; pattern?: "hatch" | "dots"; label?: string };

const ALL_RINGS: Ring[] = [...catalog.CONTEXT_PLOTS.map((p) => p.localRing as Ring), ...Object.values(catalog.FIELD_GEOMETRY).map((f) => f.localRing as Ring)];

export function FieldMap({
  fills, selected, onSelect, height = 260, showLabels = true, labelFor, ariaLabel, focusField, interactive = false, idPrefix = "fm", fitFields,
}: {
  fills: Record<string, FieldFill>; selected?: string | null; onSelect?: (id: string) => void; height?: number; showLabels?: boolean;
  labelFor?: (id: string) => string; ariaLabel: string; focusField?: string; interactive?: boolean; idPrefix?: string; fitFields?: string[];
}) {
  const { FIELD_GEOMETRY, CONTEXT_PLOTS } = useCatalog();
  const view = useMemo(() => {
    const fit = focusField ? [focusField] : fitFields;
    const rings = fit?.length ? fit.map((id) => FIELD_GEOMETRY[id as keyof typeof FIELD_GEOMETRY].localRing as Ring) : ALL_RINGS;
    const xs = rings.flatMap((r) => r.map((p) => p[1]!)), ys = rings.flatMap((r) => r.map((p) => -p[0]!));
    const pad = focusField ? 30 : fitFields?.length ? 22 : 6;
    const minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad, minY = Math.min(...ys) - pad, maxY = Math.max(...ys) + pad;
    return { minX, minY, w: maxX - minX, h: maxY - minY };
  }, [focusField, fitFields]);

  const pts = (r: Ring) => r.map((p) => `${p[1]!.toFixed(2)},${(-p[0]!).toFixed(2)}`).join(" ");
  const center = (r: Ring) => [r.reduce((s, p) => s + p[1]!, 0) / r.length, -r.reduce((s, p) => s + p[0]!, 0) / r.length];
  const hatch = `${idPrefix}-hatch`;

  return (
    <svg viewBox={`${view.minX} ${view.minY} ${view.w} ${view.h}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={ariaLabel}
      className="fmap" style={{ width: "100%", height, display: "block", background: "var(--fm-ground, #f6f6f5)", borderRadius: "var(--fm-radius, 14px)" }}>
      <defs>
        <pattern id={hatch} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="4" height="4" fill="#EEF1ED" /><line x1="0" y1="0" x2="0" y2="4" stroke="#9AA69D" strokeWidth="1.4" />
        </pattern>
      </defs>
      {/* neighbouring plots (not yours) */}
      {CONTEXT_PLOTS.map((p) => <polygon key={p.id} points={pts(p.localRing as Ring)} fill="var(--fm-plot, #E2E8DE)" stroke="var(--fm-bund, #CBD5C8)" strokeWidth={0.6} />)}
      {/* canal */}
      <rect x={-60} y={-2.6} width={340} height={2.0} fill="var(--fm-canal, #9CC7D3)" opacity={0.9} />
      {Object.entries(FIELD_GEOMETRY).map(([id, f]) => {
        const fl = fills[id];
        if (!fl) return null;
        const isSel = selected === id;
        const [cx, cy] = center(f.localRing as Ring);
        const label = labelFor?.(id);
        const poly = (
          <polygon points={pts(f.localRing as Ring)} fill={fl.pattern === "hatch" ? `url(#${hatch})` : fl.fill}
            stroke={isSel ? "var(--fm-sel, #063822)" : "var(--fm-edge, #ffffff)"} strokeWidth={isSel ? 2.6 : 1.4} strokeLinejoin="round" />
        );
        return (
          <g key={id}>
            {interactive && onSelect ? (
              <g role="button" tabIndex={0} aria-pressed={isSel} aria-label={label ?? id} style={{ cursor: "pointer", outline: "none" }} className="fm-hit"
                onClick={(e) => { e.stopPropagation(); onSelect(id); }}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(id); } }}>
                {poly}
              </g>
            ) : poly}
            {showLabels && label && (
              <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle" fontSize={focusField ? 7 : 6.2} fontWeight={700}
                fill="#0b0c0b" stroke="#ffffff" strokeWidth={2.2} paintOrder="stroke" style={{ pointerEvents: "none", fontFamily: "var(--font-ui)" }}>
                {label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export const STAGE_FILL: Record<string, string> = {
  tillering: "#3d9a68", mature: "#a9aba7", harvested: "#d6d7d3", sown: "#c9cbc6", fallow: "#e2e2df", nursery: "#8fd0aa",
  transplanting: "#8fd0aa", panicle: "#0d7a42", flowering: "#2f8a57", "grain-fill": "#6f8f64",
};

/** Sequential NDVI scale (light → deep green); labelled, never colour-only. */
export const ndviColor = (v: number) => {
  const stops = [[0.1, "#eef4f0"], [0.3, "#bfe0cc"], [0.5, "#6fb68e"], [0.7, "#0d7a42"], [0.9, "#064a27"]] as const;
  for (let i = stops.length - 1; i >= 0; i--) if (v >= stops[i]![0]) return stops[i]![1];
  return stops[0][1];
};
export const ndmiColor = (v: number) => (v >= 0.3 ? "#1f211f" : v >= 0.2 ? "#5a5c58" : v >= 0.1 ? "#a9aba7" : "#e2e2df");

