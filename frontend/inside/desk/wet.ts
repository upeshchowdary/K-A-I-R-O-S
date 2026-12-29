export type Wet = "drops" | "light" | "rain" | "heavy";
/** Rain in words, by the day's total in millimetres (the weather department's own steps, with everything under 2.5 mm as a little). */
export const wetness = (mm: number): Wet | null => (mm < 0.5 ? null : mm < 2.5 ? "drops" : mm < 15.6 ? "light" : mm < 64.5 ? "rain" : "heavy");
