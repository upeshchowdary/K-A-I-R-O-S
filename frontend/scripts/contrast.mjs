// WCAG 2.x contrast check for KAIROS token pairs. Exit 1 if any required pair fails.
const hex = (h) => h.replace("#", "").match(/../g).map((x) => parseInt(x, 16) / 255);
const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const L = (h) => { const [r, g, b] = hex(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// [fg, bg, min, label] — "Daylight" (styles/tokens.css): white ground, ink, stone, paddy, forest, and the meaning colours
const pairs = [
  ["#0B0C0B", "#FFFFFF", 4.5, "ink/white"], ["#0B0C0B", "#F6F6F5", 4.5, "ink/stone-50"], ["#0B0C0B", "#EFEFED", 4.5, "ink/stone-100"],
  ["#545753", "#FFFFFF", 4.5, "ink-muted/white"], ["#545753", "#F6F6F5", 4.5, "ink-muted/stone-50"], ["#545753", "#EFEFED", 4.5, "ink-muted/stone-100"],
  ["#6C6F6B", "#FFFFFF", 4.5, "ink-soft/white"], ["#6C6F6B", "#F6F6F5", 4.5, "ink-soft/stone-50"],
  ["#FFFFFF", "#0B0C0B", 4.5, "white/ink (primary button)"], ["#0D7A42", "#FFFFFF", 4.5, "paddy text/white"], ["#09592F", "#EAF4EE", 4.5, "paddy-deep/paddy-wash (active nav, ok)"],
  ["#FFFFFF", "#08341F", 4.5, "white/forest"], ["#8FE0AD", "#08341F", 4.5, "mint/forest"], ["#BDC9C1", "#08341F", 4.5, "white 74%/forest"],
  ["#744500", "#FDF3E1", 4.5, "warning amber-ink/amber-wash"], ["#B02D15", "#FCECE8", 4.5, "danger/kumkum-wash"], ["#17578C", "#EAF2FA", 4.5, "info/water-wash"],
  ["#545753", "#EFEFED", 4.5, "nodata"], ["#FFFFFF", "#D4381B", 4.5, "white/danger button"], ["#B02D15", "#FFFFFF", 4.5, "danger text/white"],
  ["#0D7A42", "#FFFFFF", 3.0, "focus ring/white"], ["#C7820A", "#FFFFFF", 3.0, "amber non-text/white"], ["#1F6FB2", "#FFFFFF", 4.5, "water text/white"],
];
let fail = 0;
for (const [f, b, min, label] of pairs) {
  const r = ratio(f, b); const ok = r >= min; const expected = label.includes("expected fail");
  if (!ok && !expected) fail++;
  console.log(`${ok ? "PASS" : expected ? "XFAIL" : "FAIL"} ${r.toFixed(2).padStart(5)} ≥${min}  ${label}`);
}
process.exit(fail ? 1 : 0);
