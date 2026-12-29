import type { Strength } from "./types";

/** strongest first */
export const LADDER: Strength[] = ["many-trials", "field-trials", "farm-comparisons", "expert-guidance", "farmer-reports"];

/** 5 = strongest, 1 = weakest */
export const rung = (s: Strength): number => LADDER.length - LADDER.indexOf(s);
