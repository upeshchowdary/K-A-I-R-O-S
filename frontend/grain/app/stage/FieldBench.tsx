"use client";
import { useSearchParams } from "next/navigation"; import { FieldStage } from "./FieldStage"; import { lightAt } from "./light";
/** Development only: /scene/field?at=2026-12-24T01:30:00Z&cloud=20&rain=0&wind=9&h=.5 */
export function FieldBench() { const q = useSearchParams(); const n = (k: string, d: number) => Number(q.get(k) ?? d); const l = lightAt(new Date(q.get("at") ?? "2026-12-24T04:00:00Z"), 16.506, 80.648, { cloudPct: n("cloud", 10), rainMm: n("rain", 0), windKmh: n("wind", 9) }); return <div style={{ position: "fixed", inset: 0 }}><FieldStage light={l} horizon={n("h", .5)} /><p style={{ position: "relative", padding: 32, color: l.dark ? "#fff" : "#0c1a26", fontSize: 44, fontWeight: 560, letterSpacing: "-.035em" }}>Lower the water in Canal-side field</p></div>; }
