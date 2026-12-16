// WCAG 2.x contrast check for KAIROS token pairs. Exit 1 if any required pair fails.
const hex = (h) => h.replace("#", "").match(/../g).map((x) => parseInt(x, 16) / 255);
const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const L = (h) => { const [r, g, b] = hex(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// [fg, bg, min, label]
const pairs = [
  ["#161B14", "#FBF8F1", 4.5, "ink/paper"], ["#161B14", "#F3EEE3", 4.5, "ink/canvas"], ["#161B14", "#E8E1D0", 4.5, "ink/recessed"],
  ["#565B4F", "#FBF8F1", 4.5, "ink-muted/paper"], ["#565B4F", "#F3EEE3", 4.5, "ink-muted/canvas"], ["#565B4F", "#EDEEE0", 4.5, "ink-muted/leaf-50"], ["#565B4F", "#E8E1D0", 4.5, "ink-muted/recessed"],
  ["#FBF8F1", "#1F3A27", 4.5, "on-primary/brand-800"], ["#1F3A27", "#FBF8F1", 4.5, "brand-800 link/paper"], ["#1F3A27", "#EDEEE0", 4.5, "brand-800/leaf-50"],
  ["#F3EEE3", "#0E1A11", 4.5, "on-dark/night"], ["#ADABA0", "#0E1A11", 4.5, "on-dark-muted (68%)/night"], ["#D9C49A", "#0E1A11", 4.5, "brass-soft text/night"],
  ["#B08A3E", "#F3EEE3", 4.5, "gold TEXT/canvas (expected fail → use gold-ink)"], ["#6E5418", "#F3EEE3", 4.5, "gold-ink/canvas"], ["#6E5418", "#FBF8F1", 4.5, "gold-ink/paper"],
  ["#1F5F75", "#FBF8F1", 4.5, "water/paper"], ["#8E4A2E", "#FBF8F1", 4.5, "earth/paper"],
  ["#7A4B0A", "#F6EAD0", 4.5, "warning"], ["#962A30", "#F5E2DF", 4.5, "danger"], ["#1F4A2A", "#E3EADA", 4.5, "success"], ["#1D5568", "#E1EBEC", 4.5, "info"], ["#565B4F", "#E9E5DA", 4.5, "nodata"],
  ["#6C8C3C", "#FBF8F1", 3.0, "leaf-500 non-text/paper"], ["#7F8476", "#FBF8F1", 3.0, "control border/paper"], ["#7F8476", "#F3EEE3", 3.0, "control border/canvas"], ["#1F3A27", "#F3EEE3", 3.0, "focus ring/canvas"],
  ["#B08A3E", "#0E1A11", 3.0, "gold ornament/night"], ["#FBF8F1", "#962A30", 4.5, "on-danger/danger"],
];
// workspace dyes (styles/dye.css): every text colour on ground, raised and well of every dye
const DYES = {
  indigo: ["#1C2569", "#283383", "#131A4E", "#C3CBF0"], blue: ["#1F3A86", "#2A489D", "#152A66", "#CBD7F7"], paddy: ["#0D4D3B", "#14604A", "#08372A", "#BFE0D2"],
  lagoon: ["#0B4650", "#125964", "#06323A", "#BDDFE4"], madder: ["#7F1D37", "#962B47", "#5F1227", "#F6CDD5"], brick: ["#86321C", "#923A22", "#652210", "#F9D3C5"], plum: ["#47204F", "#5B2D64", "#331438", "#E3C9E8"],
};
for (const [dye, [g0, g1, g2, mute]] of Object.entries(DYES)) {
  for (const [where, bg] of [["ground", g0], ["raised", g1], ["well", g2]]) {
    pairs.push(["#EEF1FB", bg, 4.5, `rice/${dye} ${where}`], [mute, bg, 4.5, `muted/${dye} ${where}`], ["#FFD061", bg, 4.5, `turmeric link/${dye} ${where}`]);
    pairs.push(["#C3EC9B", bg, 4.5, `ok/${dye} ${where}`], ["#FFC0B5", bg, 4.5, `bad/${dye} ${where}`], ["#B5E2F6", bg, 4.5, `info/${dye} ${where}`]);
  }
}
pairs.push(["#191230", "#F4B41F", 4.5, "iron/turmeric"], ["#4A3410", "#F4B41F", 4.5, "muted/turmeric"], ["#191230", "#EEF1FB", 4.5, "iron/rice"], ["#3D3560", "#EEF1FB", 4.5, "muted/rice"], ["#5B0D1E", "#FFC0B5", 4.5, "danger button"]);
let fail = 0;
for (const [f, b, min, label] of pairs) {
  const r = ratio(f, b); const ok = r >= min; const expected = label.includes("expected fail");
  if (!ok && !expected) fail++;
  console.log(`${ok ? "PASS" : expected ? "XFAIL" : "FAIL"} ${r.toFixed(2).padStart(5)} ≥${min}  ${label}`);
}
process.exit(fail ? 1 : 0);
