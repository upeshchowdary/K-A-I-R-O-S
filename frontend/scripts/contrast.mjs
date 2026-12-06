// WCAG 2.x contrast check for KAIROS token pairs. Exit 1 if any required pair fails.
const hex = (h) => h.replace("#", "").match(/../g).map((x) => parseInt(x, 16) / 255);
const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const L = (h) => { const [r, g, b] = hex(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// [fg, bg, min, label]
const pairs = [
  ["#14251B", "#FFFFFF", 4.5, "ink/paper"], ["#14251B", "#F8FAF6", 4.5, "ink/canvas"], ["#14251B", "#F6F3E9", 4.5, "ink/warm-paper"],
  ["#506357", "#FFFFFF", 4.5, "ink-muted/paper"], ["#506357", "#F8FAF6", 4.5, "ink-muted/canvas"], ["#506357", "#F6F3E9", 4.5, "ink-muted/warm-paper"], ["#506357", "#F2F7EE", 4.5, "ink-muted/leaf-50"],
  ["#FFFFFF", "#14532D", 4.5, "on-primary/brand-800"], ["#14532D", "#FFFFFF", 4.5, "brand-800 link/paper"], ["#14532D", "#F2F7EE", 4.5, "brand-800/leaf-50"],
  ["#063822", "#F6F3E9", 4.5, "brand-950/warm-paper"], ["#246344", "#FFFFFF", 4.5, "brand-700/paper"],
  ["#B98926", "#F6F3E9", 4.5, "gold TEXT/warm (expected fail → use gold-ink)"], ["#7A5A12", "#F6F3E9", 4.5, "gold-ink/warm-paper"], ["#7A5A12", "#FFFFFF", 4.5, "gold-ink/paper"],
  ["#216B83", "#FFFFFF", 4.5, "water/paper"], ["#79563D", "#FFFFFF", 4.5, "earth/paper"],
  ["#85520A", "#FFF4DC", 4.5, "warning-ink/warning-surface"], ["#A52E35", "#FDECEC", 4.5, "danger-ink/danger-surface"], ["#14532D", "#E6F2E4", 4.5, "success-ink/success-surface"], ["#1D5C73", "#E5F1F5", 4.5, "info-ink/info-surface"],
  ["#619A43", "#FFFFFF", 3.0, "leaf-500 non-text/paper"], ["#7A8F80", "#FFFFFF", 3.0, "control border/paper"], ["#7A8F80", "#F8FAF6", 3.0, "control border/canvas"], ["#14532D", "#F8FAF6", 3.0, "focus ring/canvas"],
  ["#B98926", "#FFFFFF", 3.0, "gold ornament non-text/paper"], ["#FFFFFF", "#A52E35", 4.5, "on-danger/danger"],
];
let fail = 0;
for (const [f, b, min, label] of pairs) {
  const r = ratio(f, b); const ok = r >= min; const expected = label.includes("expected fail");
  if (!ok && !expected) fail++;
  console.log(`${ok ? "PASS" : expected ? "XFAIL" : "FAIL"} ${r.toFixed(2).padStart(5)} ≥${min}  ${label}`);
}
process.exit(fail ? 1 : 0);
