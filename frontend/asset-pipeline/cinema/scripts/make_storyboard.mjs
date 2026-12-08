// Generates docs/frontend/overview/STORYBOARD.md from SHOT_MANIFEST.json (never edit the .md by hand).
// Usage (from frontend/): node asset-pipeline/cinema/scripts/make_storyboard.mjs
import fs from "node:fs";
import path from "node:path";

const docs = path.resolve(import.meta.dirname, "../../../../docs/frontend/overview");
const m = JSON.parse(fs.readFileSync(path.join(docs, "SHOT_MANIFEST.json"), "utf8"));
const tc = (f) => { const s = f / m.fps; return `${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(2).padStart(5, "0")}`; };
const pose = (p) => `(${p.pos.join(", ")}) hdg ${p.headingDeg}° pitch ${p.pitchDeg}°`;
const out = [`# Overview v3 — Storyboard (generated from SHOT_MANIFEST.json v${m.version})`, "",
  `${m.frames} frames @ ${m.fps} fps (${(m.frames / m.fps).toFixed(0)} s), shutter ${m.shutterDeg}°. Camera poses are blocking proposals. Frame ranges are end-exclusive.`, ""];
for (const c of m.chapters) {
  out.push(`## ${c.id.slice(2)} | ${c.title} | ${tc(c.frameStart)}–${tc(c.frameEnd)} | frames ${c.frameStart}–${c.frameEnd - 1} | ${c.lightPhase}`, "");
  const h = c.copy.h1 ?? c.copy.h2;
  out.push(`**Copy:** ${c.copy.eyebrow ? `_${c.copy.eyebrow}_ · ` : ""}**${h}** ${c.copy.sub ?? c.copy.body ?? ""}`, "");
  for (const s of c.segments) {
    out.push(`- **${s.id}** frames ${s.frames[0]}–${s.frames[1] - 1}, ${s.lensMm[0] === s.lensMm[1] ? s.lensMm[0] : s.lensMm.join("→")} mm, ${s.zRef}${s.set ? `, set: ${s.set}` : ""}`);
    out.push(`  - start ${pose(s.camStart)} → end ${pose(s.camEnd)}`);
    out.push(`  - ${s.motion}. Focus: ${s.focus}.`);
  }
  for (const k of c.cuts) out.push(`- Cut @${k.atFrame}: ${k.type}, ${k.occluder}. ${k.note ?? ""}`);
  out.push(`- Out: ${c.transitionOut.type}${c.transitionOut.occluder ? `, ${c.transitionOut.occluder}` : ""}${c.transitionOut.match ? `, ${c.transitionOut.match}` : ""}`);
  if (c.physics.length) out.push(`- Physics: ${c.physics.join("; ")}`);
  if (c.overlayCues.length) out.push(`- Overlays: ${c.overlayCues.map((o) => `${o.id} [${o.frames.join("–")}] ${o.kind}: ${o.content ?? o.source ?? ""}${o.label ? ` (${o.label})` : ""}`).join("; ")}`);
  out.push(`- CTA: ${c.ctas.map((x) => `${x.label} → \`${x.route}\`${x.primary ? " (primary)" : ""}`).join(", ")} · Features: ${c.features.join(", ") || "—"}`);
  out.push(`- A11y: ${c.a11ySummary}`, "");
}
fs.writeFileSync(path.join(docs, "STORYBOARD.md"), out.join("\n"));
console.log(`STORYBOARD.md: ${m.chapters.length} chapters`);
