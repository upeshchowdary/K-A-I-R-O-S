/**
 * M04 paddy leaf triage on the server (ONNX Runtime): the second opinion for rice leaves.
 * Model, calibration and thresholds come from models/m04/m04_bundle.json (trained in Colab,
 * training/colab/m04_paddy_triage.py). Preprocessing reproduces the bundle's recipe exactly:
 * EXIF transpose -> RGB -> long side 320 (bicubic) -> centred on a 320 square filled with
 * PAD_RGB -> /255 -> ImageNet mean/std -> NCHW. A parity test checks it against Colab's pixels.
 *
 * Decision (bundle "decision.order"): energy > threshold -> UNSUPPORTED; calibrated p >= class
 * threshold -> ACCEPTED_TRIAGE; else UNCERTAIN. The model is not shipped in git: see models/README.
 */
import fs from "node:fs";
import path from "node:path";
import type { InferenceSession, Tensor } from "onnxruntime-node";

type Bundle = {
  classes: string[]; class_kinds: Record<string, string>; artifact_sha256: string;
  preprocess: { resize: { long_side: number }; pad: { square: number; fill_rgb: [number, number, number] }; mean: number[]; std: number[] };
  calibration: { temperature: number };
  decision: { energy_threshold: number; class_thresholds: Record<string, number | null> };
};
export interface M04Result {
  decision: "ACCEPTED_TRIAGE" | "UNCERTAIN" | "UNSUPPORTED";
  top: { label: string; p: number }[];
  energy: number;
}

const DIR = path.resolve(/*turbopackIgnore: true*/ process.cwd(), "models/m04");
let loaded: Promise<{ bundle: Bundle; session: InferenceSession; ort: typeof import("onnxruntime-node") } | null> | null = null;

export function m04Available(): boolean {
  return fs.existsSync(/*turbopackIgnore: true*/ path.join(DIR, "m04_model.onnx")) && fs.existsSync(/*turbopackIgnore: true*/ path.join(DIR, "m04_bundle.json"));
}

async function load() {
  if (!m04Available()) return null;
  // 294 MB on disk: left out of the build, and simply absent where the model is not used
  const ort = await import(/*turbopackIgnore: true*/ "onnxruntime-node");
  const bundle = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ path.join(DIR, "m04_bundle.json"), "utf8")) as Bundle;
  const session = await ort.InferenceSession.create(path.join(DIR, "m04_model.onnx"), { executionProviders: ["cpu"], graphOptimizationLevel: "all" });
  return { bundle, session, ort };
}

/** The bundle's letterbox, as uint8 HWC (exported for the parity test). */
export async function letterbox(image: Buffer, b: Bundle["preprocess"]): Promise<Uint8Array> {
  const { default: sharp } = await import("sharp"); // here, so Eye works on a server that never runs this model
  const side = b.pad.square, long = b.resize.long_side;
  const img = sharp(image, { failOn: "none" }).rotate(); // EXIF orientation
  const meta = await img.metadata();
  const ow = meta.autoOrient?.width ?? meta.width ?? 1, oh = meta.autoOrient?.height ?? meta.height ?? 1;
  const s = long / Math.max(ow, oh);
  const w = Math.max(1, Math.round(ow * s)), h = Math.max(1, Math.round(oh * s));
  const resized = await img.removeAlpha().toColourspace("srgb").resize(w, h, { kernel: "cubic", fit: "fill" }).raw().toBuffer();
  const [r, g, bl] = b.pad.fill_rgb;
  const out = new Uint8Array(side * side * 3);
  for (let i = 0; i < side * side; i++) { out[i * 3] = r; out[i * 3 + 1] = g; out[i * 3 + 2] = bl; }
  const x0 = Math.floor((side - w) / 2), y0 = Math.floor((side - h) / 2);
  for (let y = 0; y < h; y++) out.set(resized.subarray(y * w * 3, (y + 1) * w * 3), ((y + y0) * side + x0) * 3);
  return out;
}

function toTensor(u8: Uint8Array, side: number, mean: number[], std: number[]): Float32Array {
  const f = new Float32Array(3 * side * side), plane = side * side;
  for (let i = 0; i < plane; i++) for (let c = 0; c < 3; c++) f[c * plane + i] = (u8[i * 3 + c]! / 255 - mean[c]!) / std[c]!;
  return f;
}

/** Raw logits for preprocessed pixels (exported for the parity test). */
export async function logitsFor(u8: Uint8Array): Promise<Float32Array | null> {
  loaded ??= load().catch(() => null);
  const m = await loaded;
  if (!m) return null;
  const side = m.bundle.preprocess.pad.square;
  const input = new m.ort.Tensor("float32", toTensor(u8, side, m.bundle.preprocess.mean, m.bundle.preprocess.std), [1, 3, side, side]);
  const out = await m.session.run({ [m.session.inputNames[0]!]: input });
  return (out[m.session.outputNames[0]!] as Tensor).data as Float32Array;
}

export async function bundleInfo(): Promise<Bundle | null> {
  loaded ??= load().catch(() => null);
  return (await loaded)?.bundle ?? null;
}

export async function classifyLeaf(image: Buffer): Promise<M04Result | null> {
  const b = await bundleInfo();
  if (!b) return null;
  const z = await logitsFor(await letterbox(image, b.preprocess));
  if (!z) return null;
  const T = b.calibration.temperature;
  const scaled = Array.from(z, (v) => v / T);
  const mx = Math.max(...scaled);
  const sumExp = scaled.reduce((a, v) => a + Math.exp(v - mx), 0);
  const p = scaled.map((v) => Math.exp(v - mx) / sumExp);
  const energy = -T * (mx + Math.log(sumExp)); // -T * logsumexp(z / T)
  const order = p.map((v, i) => [v, i] as const).sort((a, c) => c[0] - a[0]);
  const [pTop, iTop] = order[0]!;
  const thr = b.decision.class_thresholds[b.classes[iTop]!];
  const decision = energy > b.decision.energy_threshold ? "UNSUPPORTED" : thr != null && pTop >= thr ? "ACCEPTED_TRIAGE" : "UNCERTAIN";
  return { decision, energy, top: order.slice(0, 3).map(([v, i]) => ({ label: b.classes[i]!, p: v })) };
}
