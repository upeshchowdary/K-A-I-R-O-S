// Generates docs/frontend/overview/STORYBOARD.md from SHOT_MANIFEST.json + lib/i18n/overview.en.json (never edit the .md by hand).
// Usage (from frontend/): node asset-pipeline/cinema/scripts/make_storyboard.mjs
import fs from "node:fs";
import path from "node:path";

const docs = path.resolve(import.meta.dirname, "../../../../docs/frontend/overview");
const m = JSON.parse(fs.readFileSync(path.join(docs, "SHOT_MANIFEST.json"), "utf8"));
const copy = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../lib/i18n/overview.en.json"), "utf8"));
const tc = (f) => { const s = f / m.fps; return `${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(2).padStart(5, "0")}`; };
const pose = (k) => `f${k.f} (${k.pos.map((v) => v.toFixed(2)).join(", ")}) hdg ${k.headingDeg}° pitch ${k.pitchDeg}° focus ${k.focusM} m`;
const out = [`# Overview v3 — Storyboard (generated from SHOT_MANIFEST.json v${m.version}, world v${m.worldVersion})`, "",
  `${m.frames} frames @ ${m.fps} fps (${(m.frames / m.fps).toFixed(0)} s), shutter ${m.shutterDeg}°. Positions are world metres, z absolute. Frame ranges are end-exclusive. Speed limits (m/s): ${Object.entries(m.speedLimitsMs).map(([k, v]) => `${k} ${v}`).join(", ")}.`, ""];
for (const c of m.chapters) {
  const k = copy.chapters[c.copyKey];
  out.push(`## ${k.kicker} | ${tc(c.frameStart)}–${tc(c.frameEnd)} | frames ${c.frameStart}–${c.frameEnd - 1} | ${c.lightPhase}${c.lightPhaseEnd ? ` → ${c.lightPhaseEnd}` : ""} | cost ${c.costClass}`, "");
  out.push(`**${k.headline}** ${k.support}${k.proof ? ` _Proof: ${k.proof}_` : ""}`, "");
  for (const s of c.segments) {
    const tags = [s.hold && `hold: ${s.hold}`, s.locked && "locked", s.shake && `shake ${s.shake.preset} ${s.shake.amp}×`, s.timeScale && `time ${s.timeScale.join("→")}×`, s.set !== "world" && `set: ${s.set}`].filter(Boolean);
    out.push(`- **${s.id}** frames ${s.frames[0]}–${s.frames[1] - 1}, ${s.lensMm} mm f/${s.fStop.join("→f/")}, ${s.class}, ${s.speedMs} m/s${tags.length ? ` · ${tags.join(" · ")}` : ""}`);
    out.push(`  - ${s.motion}. Focus: ${s.focus}.`);
    out.push(`  - ${s.keys.map(pose).join(" → ")}`);
  }
  for (const x of c.cuts) out.push(`- Cut @${x.atFrame}: ${x.type}, ${x.occluder}. ${x.note ?? ""}`);
  const t = c.transitionOut;
  out.push(`- Out: ${t.type}${t.occluder ? `, ${t.occluder}` : ""}${t.match ? `, ${t.match}` : ""}`);
  if (c.physics.length) out.push(`- Physics: ${c.physics.join("; ")}`);
  if (c.overlayCues.length) out.push(`- Overlays: ${c.overlayCues.map((o) => `${o.id} [${o.frames.join("–")}] ${o.kind}${o.copy ? ` ("${k[o.copy]}")` : ""}`).join("; ")}`);
  if (c.ctas.length) out.push(`- CTA: ${c.ctas.map((x) => `${k.ctas[x.key]} → \`${x.route}\`${x.primary ? " (primary)" : ""}`).join(", ")}`);
  out.push(`- Features: ${c.features.join(", ") || "—"} · Mobile crop centre ${c.mobileCrop.centerX}`);
  out.push(`- A11y: ${k.a11y}`, "");
}
out.push(`_${copy.footer}_`, "");
fs.writeFileSync(path.join(docs, "STORYBOARD.md"), out.join("\n"));
console.log(`STORYBOARD.md: ${m.chapters.length} chapters, ${m.chapters.flatMap((c) => c.segments).length} shots`);
