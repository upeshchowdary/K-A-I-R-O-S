/**
 * Runs the exported outlook model (data/forecast/model.json) without any machine-learning library. The file
 * format is described in scripts/prices/outlook_export.py; tests/unit/forecast-parity.test.ts checks this code
 * against LightGBM's own answers.
 */
export interface Tree {
  /** feature of each split; next node left/right (negative = leaf, -1 is the first leaf) */
  f: number[]; l: number[]; r: number[];
  /** threshold, or the place in `c` for a split on the crop */
  t: number[];
  /** a missing value: 0 counts as zero, 1 goes right, 2 goes left; -1 marks a split on the crop */
  m: number[];
  c: number[][];
  v: number[];
}

export function runTrees(trees: readonly Tree[], x: readonly number[]): number {
  let total = 0;
  for (const tree of trees) {
    let at = tree.f.length ? 0 : -1;
    while (at >= 0) {
      const value = x[tree.f[at]!]!, kind = tree.m[at]!, cut = tree.t[at]!;
      const missing = Number.isNaN(value);
      const left = kind === -1 ? tree.c[cut]!.includes(value) : missing && kind ? kind === 2 : (missing ? 0 : value) <= cut;
      at = left ? tree.l[at]! : tree.r[at]!;
    }
    total += tree.v[-at - 1]!;
  }
  return total;
}
