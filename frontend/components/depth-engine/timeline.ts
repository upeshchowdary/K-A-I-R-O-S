/**
 * ch01 lab scroll script: calm → storm approaches → first drops / wet rock → heavy rain (lens,
 * lightning) → golden preview. Keyframes are complete (every channel at every key), so the GSAP master
 * timeline built from them and the pure sampler below give identical values — scroll is exactly
 * reversible, and reduced-motion can jump to the same states.
 */
import type { Channels, Phase } from "./store";
import { CALM } from "./store";

export interface Key { at: number; ch: Partial<Channels> }

export const CH01_KEYS: Key[] = [
  { at: 0.0, ch: {} },
  { at: 0.1, ch: { dolly: 0.08 } },
  { at: 0.32, ch: { storm: 1, haze: 0.35, dolly: 0.32, drift: -0.35, title: 0 } },
  { at: 0.5, ch: { rain: 0.3, wet: 0.55, haze: 0.5, dolly: 0.55, rise: 0.25, drift: -0.15, focusRock: 1 } },
  { at: 0.58, ch: { rain: 0.8, wet: 0.85, lens: 0.6, lightning: 1, haze: 0.8, dolly: 0.66 } },
  { at: 0.78, ch: { rain: 1, wet: 1, lens: 1, haze: 1, dolly: 0.85, rise: 0.4, drift: 0.2 } },
  { at: 0.86, ch: { rain: 0, lens: 0, lightning: 0, haze: 0.3, storm: 0.45, dolly: 0.92 } },
  { at: 1.0, ch: { storm: 0, golden: 1, haze: 0.08, wet: 0.7, dolly: 1, rise: 0.5, drift: 0.3, focusRock: 0.6 } },
];

/** Expand partial keys into complete ones (values carry forward). */
export function completeKeys(keys: Key[]): Array<{ at: number; ch: Channels }> {
  let cur: Channels = { ...CALM };
  return keys.map((k) => { cur = { ...cur, ...k.ch }; return { at: k.at, ch: { ...cur } }; });
}

export const easeSineInOut = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;

/** Channel values at scroll progress p (0..1) — the same curve GSAP plays with ease "sine.inOut". */
export function sampleChannels(keys: Array<{ at: number; ch: Channels }>, p: number): Channels {
  if (p <= keys[0]!.at) return { ...keys[0]!.ch };
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1]!, b = keys[i]!;
    if (p <= b.at) {
      const t = easeSineInOut((p - a.at) / Math.max(1e-9, b.at - a.at));
      const out = {} as Channels;
      for (const k of Object.keys(a.ch) as Array<keyof Channels>) out[k] = a.ch[k] + (b.ch[k] - a.ch[k]) * t;
      return out;
    }
  }
  return { ...keys[keys.length - 1]!.ch };
}

export function phaseAt(p: number): Phase {
  if (p < 0.14) return "calm";
  if (p < 0.36) return "approach";
  if (p < 0.52) return "drops";
  if (p < 0.855) return "heavy";
  return "golden";
}

/** Representative progress of each phase (reduced-motion jumps and capture positions). */
export const PHASE_PROGRESS: Record<Phase, number> = { calm: 0.03, approach: 0.3, drops: 0.48, heavy: 0.72, golden: 0.99 };
