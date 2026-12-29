// @vitest-environment node
/**
 * The served M04 must see exactly what it saw in Colab: same pixels in, same answer out.
 * Uses the 16 parity cases shipped in models/m04 (skipped when the model is not downloaded).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { bundleInfo, letterbox, logitsFor, m04Available } from "@/lib/eye/server/m04";

const P = path.resolve(process.cwd(), "models/m04/parity");
const ready = m04Available() && fs.existsSync(path.join(P, "expected.json"));

describe.skipIf(!ready)("M04 served parity with Colab", () => {
  it("letterbox pixels and logits match the training notebook", async () => {
    const exp = JSON.parse(fs.readFileSync(path.join(P, "expected.json"), "utf8")) as { n: number; logits: number[][]; labels: number[] };
    const b = (await bundleInfo())!;
    let worstPix = 0, meanPix = 0, worstLogit = 0, argmaxAgree = 0;
    for (let k = 0; k < exp.n; k++) {
      const ours = await letterbox(fs.readFileSync(path.join(P, `case_${k}.img`)), b.preprocess);
      const theirs = fs.readFileSync(path.join(P, `letterbox_${k}.bin`));
      let sum = 0;
      for (let i = 0; i < ours.length; i++) { const d = Math.abs(ours[i]! - theirs[i]!); sum += d; if (d > worstPix) worstPix = d; }
      meanPix = Math.max(meanPix, sum / ours.length);
      const z = (await logitsFor(ours))!;
      const zr = exp.logits[k]!;
      worstLogit = Math.max(worstLogit, ...zr.map((v, i) => Math.abs(v - z[i]!)));
      const am = (a: ArrayLike<number>) => Array.from(a).indexOf(Math.max(...Array.from(a)));
      argmaxAgree += Number(am(z) === am(zr));
    }
    console.log({ worstPix, meanPixPerImageMax: meanPix, worstLogit, argmaxAgree, n: exp.n });
    expect(argmaxAgree).toBe(exp.n);       // same answer on every case
    expect(meanPix).toBeLessThan(2);       // resampling differences only (PIL vs libvips bicubic)
    expect(worstLogit).toBeLessThan(0.75); // small logit drift from those pixel differences
  }, 60_000);
});
