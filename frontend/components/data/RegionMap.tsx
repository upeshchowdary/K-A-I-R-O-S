"use client";
/** Abstract regional/market SVG map (synthetic geometry, abstract origin). Shared by Supply and the Maps fallback. */
import type { SupplyRegion } from "@/lib/demo/types";
import { useCatalog } from "@/lib/data";

export const PRESSURE_FILL: Record<SupplyRegion["pressure"], string> = {
  HIGH_PRESSURE: "#C9875F", NORMAL_RANGE: "#DCD3A9", LOW_PRESSURE: "#8DB5C3", INSUFFICIENT_EVIDENCE: "url(#rm-hatch)",
};

export function RegionMap({ selected, onSelect, showMarkets = true, height = 360, label, regionLabel, marketLabel, selectedMarket, onSelectMarket, showRegions = true }: {
  selected?: string | null; onSelect?: (id: string) => void; showMarkets?: boolean; height?: number; label: string;
  regionLabel: (id: string) => string; marketLabel?: (id: string) => string; selectedMarket?: string | null; onSelectMarket?: (id: string) => void; showRegions?: boolean;
}) {
  const { SUPPLY_REGIONS, MARKETS } = useCatalog();
  const S = 1000; // degrees → svg units
  const tx = (lon: number) => lon * S, ty = (lat: number) => -lat * S;
  return (
    <svg viewBox="-280 -200 600 520" role="img" aria-label={label} style={{ width: "100%", height, display: "block", background: "#EEF2EA", borderRadius: 14 }}>
      <defs>
        <pattern id="rm-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#EEF1ED" /><line x1="0" y1="0" x2="0" y2="8" stroke="#9AA69D" strokeWidth="2" /></pattern>
      </defs>
      {showRegions && SUPPLY_REGIONS.map((r) => {
        const pts = r.ring.map(([lon, lat]) => `${tx(lon)},${ty(lat)}`).join(" ");
        const cx = r.ring.slice(0, 4).reduce((s, p) => s + tx(p[0]), 0) / 4, cy = r.ring.slice(0, 4).reduce((s, p) => s + ty(p[1]), 0) / 4;
        const sel = selected === r.id;
        return (
          <g key={r.id} role={onSelect ? "button" : undefined} tabIndex={onSelect ? 0 : undefined} aria-pressed={onSelect ? sel : undefined} aria-label={onSelect ? regionLabel(r.id) : undefined}
            onClick={onSelect ? () => onSelect(r.id) : undefined} onKeyDown={onSelect ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(r.id); } } : undefined}
            style={{ cursor: onSelect ? "pointer" : undefined, outline: "none" }} className="fm-hit">
            <polygon points={pts} fill={PRESSURE_FILL[r.pressure]} opacity={showMarkets ? 0.85 : 1} stroke={sel ? "#063822" : "#fff"} strokeWidth={sel ? 4 : 2} />
            <text x={cx} y={cy - (showMarkets ? 46 : 0)} textAnchor="middle" fontSize={15} fontWeight={750} fill="#14251B" stroke="#fff" strokeWidth={3} paintOrder="stroke" style={{ pointerEvents: "none" }}>{regionLabel(r.id)}</text>
          </g>
        );
      })}
      {/* farm marker (illustrative) */}
      <g><circle cx={0} cy={0} r={7} fill="#063822" /><circle cx={0} cy={0} r={13} fill="none" stroke="#063822" strokeWidth={2} /></g>
      {showMarkets && MARKETS.map((m) => {
        const sel = selectedMarket === m.id;
        const [lon, lat] = m.lonlat;
        return (
          <g key={m.id} role={onSelectMarket ? "button" : undefined} tabIndex={onSelectMarket ? 0 : undefined} aria-pressed={onSelectMarket ? sel : undefined} aria-label={marketLabel?.(m.id)}
            onClick={onSelectMarket ? () => onSelectMarket(m.id) : undefined} onKeyDown={onSelectMarket ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelectMarket(m.id); } } : undefined}
            style={{ cursor: onSelectMarket ? "pointer" : undefined, outline: "none" }} className="fm-hit">
            <rect x={tx(lon) - 9} y={ty(lat) - 9} width={18} height={18} rx={4} transform={`rotate(45 ${tx(lon)} ${ty(lat)})`} fill={sel ? "#063822" : "#fff"} stroke="#063822" strokeWidth={3} />
            {marketLabel && <text x={tx(lon) + 16} y={ty(lat) + 5} fontSize={13} fontWeight={700} fill="#14251B" stroke="#fff" strokeWidth={3} paintOrder="stroke" style={{ pointerEvents: "none" }}>{marketLabel(m.id)}</text>}
          </g>
        );
      })}
    </svg>
  );
}
