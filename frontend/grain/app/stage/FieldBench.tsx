"use client";
import { useSearchParams } from "next/navigation"; import { FieldStage } from "./FieldStage"; import { lightAt } from "./light";
/** Development only: /scene/field?at=2026-12-24T01:30:00Z&cloud=20&rain=0&wind=9&h=.5&x=.7&y=.3&r=24 */
export function FieldBench() { const q = useSearchParams(); const n = (k: string, d: number) => Number(q.get(k) ?? d); const l = lightAt(new Date(q.get("at") ?? "2026-12-24T04:00:00Z"), 16.506, 80.648, { cloudPct: n("cloud", 10), rainMm: n("rain", 0), windKmh: n("wind", 9) }); return <div style={{ position: "fixed", inset: 0 }}><FieldStage light={l} horizon={n("h", .6)} body={{ x: n("x", .7), y: n("y", .3), r: n("r", 22) }} /></div>; }
