/** The six days that decide a paddy season. Days count from transplanting, for a 120 to 125 day variety raised about 22 days in the nursery. */
export interface Decision { day: number; name: string; line: string }

export const DECISIONS: Decision[] = [
  // 2-3 seedlings a hill: ICAR-NRRI Technology Bulletin 179, https://icar-crri.in/wp-content/uploads/2022/02/Tech-NRRI-179-English.pdf
  { day: 0, name: "Transplanting", line: "Two or three seedlings to a hill, after the canal opens." },
  // Split nitrogen, first top dressing "at 3 weeks after transplanting", second at panicle initiation: same bulletin, 179
  { day: 21, name: "First top dressing", line: "Urea when the tillers come, and only what the soil test leaves short." },
  // Stem borer and leaf folder sprays at 45-50 days: https://epubs.icar.org.in/index.php/IJAgS/article/download/122328/47424/328317
  // Stop above 3 m/s (10.8 km/h) of wind: ICAR, https://epubs.icar.org.in/index.php/IndFarm/article/download/174270/67831/552293
  // Rainfast after 2 to 4 hours: https://ag.fmc.com/ph/en/products/insecticides/prevathon-5sc-insect-control. The app looks for 3 (lib/maps/agro.ts)
  { day: 45, name: "Spray window", line: "Light wind, then three dry hours. KAIROS finds them in the forecast." },
  // Heading comes 32 to 38 days before a wet-season harvest: http://www.knowledgebank.irri.org/step-by-step-production/postharvest/harvesting
  // "Extremely sensitive to water shortage at the flowering stage", 5 cm of water: http://www.knowledgebank.irri.org/step-by-step-production/growth/water-management
  { day: 70, name: "The panicle comes out", line: "Keep water standing now. This is when dryness costs most." },
  // "Drained 7-10 days before harvest": http://www.knowledgebank.irri.org/step-by-step-production/growth/water-management
  { day: 95, name: "Drain the field", line: "Ten days before the cut, so the machine does not sink." },
  // "When 80-85% of the grains are straw colored": http://www.knowledgebank.irri.org/step-by-step-production/postharvest/harvesting
  { day: 105, name: "Harvest", line: "Cut when four grains in five have turned gold." },
];
export const LAST_DAY = 105;

/** Where the opening words leave, and where each decision is held on the way down the section (0 to 1). */
export const OPEN = 0.085;
export const HOLDS: [number, number][] = [[0.13, 0.205], [0.285, 0.36], [0.44, 0.515], [0.6, 0.675], [0.755, 0.83], [0.905, 1]];
/** The plant creeps on by this many days while a decision is read, so it never looks frozen. */
const DRIFT = 0.7;

/** Scroll progress to day: quick growth between decisions, almost none while one is read. */
export function dayAt(p: number): number {
  let from = 0; let day = 0;
  for (let i = 0; i < HOLDS.length; i++) {
    const hold = HOLDS[i]; const d = DECISIONS[i]; if (!hold || !d) break;
    const a = i === 0 ? 0 : d.day - DRIFT / 2; const b = i === HOLDS.length - 1 ? LAST_DAY : d.day + DRIFT / 2;
    if (p < hold[0]) { const t = Math.max(0, (p - from) / (hold[0] - from)); return day + (a - day) * t * t * (3 - 2 * t); }
    if (p <= hold[1]) return a + ((b - a) * (p - hold[0])) / (hold[1] - hold[0]);
    from = hold[1]; day = b;
  }
  return LAST_DAY;
}
