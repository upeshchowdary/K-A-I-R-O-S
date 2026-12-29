/**
 * The "Latest" picture on Maps: for each piece of ground the newest satellite pass that was clear enough there.
 * The server paints it, the page reads its day back, and both take the rule from here.
 */
export const LATEST = {
  /** a pass is shown where less than this part of the ground around a place lies under cloud (owner, 28 December 2026) */
  cloud: 0.25,
  /** how far back to look before saying that there is none */
  days: 60,
} as const;

/** Satellite pictures are drawn for the south of India only: every other square would spend the free allowance. */
export const SOUTH = { west: 74, south: 10, east: 88, north: 22 } as const;
export const inSouth = (lng: number, lat: number) => lng > SOUTH.west && lng < SOUTH.east && lat > SOUTH.south && lat < SOUTH.north;

/** What the second picture carries in its three colours: days before the asked day, cloud, and the days before of the newest pass of all. */
export const DAY_STEP = 4, CLOUD_STEP = 250;

export interface Pass {
  /** the day the picture on the map was taken, YYYY-MM-DD */
  day: string;
  /** how much of the ground around lay under cloud, 0 to 100 */
  cloudPct: number;
  /** a newer pass that was too cloudy here, when there was one */
  cloudy: string | null;
}

const before = (end: string, days: number) => new Date(Date.parse(`${end}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

export function passOf(end: string, red: number, green: number, blue: number): Pass {
  const shown = Math.round(red / DAY_STEP), newest = Math.round(blue / DAY_STEP);
  return { day: before(end, shown), cloudPct: Math.round((green / CLOUD_STEP) * 100), cloudy: newest < shown ? before(end, newest) : null };
}
