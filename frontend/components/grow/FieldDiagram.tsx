"use client";
/**
 * The field from above, drawn from the practice's layout: which rows carry the main crop, which the
 * added one, where the water trench sits. A plan, not a picture: flat marks, two colours of meaning.
 */
import type { Layout } from "@/lib/grow/types";

const W = 320, H = 132, PAD = 10;

/** deterministic scatter for broadcast seed (same drawing on every render) */
function scatter(n: number, seed: number): [number, number][] {
  let x = seed;
  const r = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
  return Array.from({ length: n }, () => [PAD + r() * (W - 2 * PAD), PAD + r() * (H - 2 * PAD)]);
}

function Column({ x, kind }: { x: number; kind: "main" | "with" | "gap" }) {
  if (kind === "gap") return null;
  const dots = [];
  for (let y = PAD + 6; y < H - PAD; y += 11) dots.push(<circle key={y} cx={x} cy={y} r={kind === "with" ? 3.4 : 2.6} />);
  return <g className={kind === "with" ? "gd-with" : "gd-main"}>{dots}</g>;
}

export function FieldDiagram({ layout, label }: { layout: Layout; label: string }) {
  if (layout.kind === "none") return null;
  let body: React.ReactNode = null;
  if (layout.kind === "rows" && layout.unit) {
    const unit = layout.unit;
    const step = Math.max(9, Math.min(16, (W - 2 * PAD) / Math.max(unit.length * 2, 16)));
    const cols: ("main" | "with" | "gap")[] = [];
    while ((cols.length + 1) * step < W - 2 * PAD) cols.push(unit[cols.length % unit.length]!);
    body = cols.map((k, i) => <Column key={i} x={PAD + step / 2 + i * step} kind={k} />);
  } else if (layout.kind === "trench") {
    const cols = [];
    for (let x = PAD + 44; x < W - PAD; x += 12) cols.push(<Column key={x} x={x} kind="main" />);
    body = (
      <>
        <rect className="gd-water" x={PAD} y={PAD} width={26} height={H - 2 * PAD} rx={4} />
        <rect className="gd-water" x={PAD} y={H - PAD - 16} width={W - 2 * PAD} height={16} rx={4} />
        <g className="gd-fish">{[[23, 34], [22, 74], [80, 116], [180, 116], [260, 117]].map(([x, y], i) => <path key={i} d={`M${x! - 5} ${y} q5 -4 10 0 q-5 4 -10 0 m10 0 l4 -3 v6 z`} />)}</g>
        <g clipPath="url(#gd-clip)">{cols}</g>
        <clipPath id="gd-clip"><rect x={PAD + 30} y={PAD} width={W - 2 * PAD - 30} height={H - 2 * PAD - 20} /></clipPath>
      </>
    );
  } else if (layout.kind === "border") {
    const inner = [];
    for (let x = PAD + 26; x < W - PAD - 20; x += 12) inner.push(<Column key={x} x={x} kind="main" />);
    const ring = [];
    for (let x = PAD + 6; x < W - PAD; x += 12) ring.push(<circle key={`t${x}`} cx={x} cy={PAD + 6} r={3.4} />, <circle key={`b${x}`} cx={x} cy={H - PAD - 6} r={3.4} />);
    for (let y = PAD + 18; y < H - PAD - 12; y += 12) ring.push(<circle key={`l${y}`} cx={PAD + 6} cy={y} r={3.4} />, <circle key={`r${y}`} cx={W - PAD - 6} cy={y} r={3.4} />);
    body = (<><g clipPath="url(#gd-in)">{inner}</g><clipPath id="gd-in"><rect x={PAD + 16} y={PAD + 16} width={W - 2 * PAD - 32} height={H - 2 * PAD - 32} /></clipPath><g className="gd-with">{ring}</g></>);
  } else if (layout.kind === "broadcast") {
    const cols = [];
    for (let x = PAD + 6; x < W - PAD; x += 12) cols.push(<Column key={x} x={x} kind="main" />);
    body = (<><g className="gd-faint">{cols}</g><g className="gd-with">{scatter(70, 7).map(([x, y], i) => <circle key={i} cx={x} cy={y} r={2.4} />)}</g></>);
  } else if (layout.kind === "canopy") {
    const palms: [number, number][] = [];
    for (let x = 50; x < W; x += 110) for (let y = 34; y < H; y += 64) palms.push([x, y]);
    body = (
      <>
        <g className="gd-palm">{palms.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={22} />)}</g>
        <g className="gd-with">{palms.filter(([x, y]) => x + 110 < W && y + 64 < H).map(([x, y], i) => <circle key={i} cx={x + 55} cy={y + 32} r={7} />)}</g>
      </>
    );
  }
  return (
    <figure className="gd">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <rect className="gd-ground" x={0.5} y={0.5} width={W - 1} height={H - 1} rx={12} />
        {body}
      </svg>
    </figure>
  );
}
