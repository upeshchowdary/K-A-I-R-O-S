/** Which of Esri's photographs lies on the map at one level, out of its list of every photograph it holds for a place. */
export interface Citation { SRC_DATE: number | null; SRC_RES: number | null; SRC_ACC: number | null; NICE_NAME: string | null; NICE_DESC: string | null; MinMapLevel: number; MaxMapLevel: number }

/** With `enlarged`, where nothing was photographed for this level the next one up counts, as on a map that enlarges it. */
export function drawnAt<T extends Pick<Citation, "SRC_RES" | "MinMapLevel" | "MaxMapLevel">>(all: T[], z: number, enlarged: boolean): T | null {
  const level = enlarged ? Math.min(z, Math.max(...all.map((a) => a.MaxMapLevel))) : z;
  return all.filter((a) => a.MinMapLevel <= level && level <= a.MaxMapLevel).sort((a, b) => (a.SRC_RES ?? 99) - (b.SRC_RES ?? 99))[0] ?? null;
}
/** The level of the pieces a map draws, for how close it stands and how large it takes a piece to be. */
export const levelOf = (zoom: number, tileSize: number, most: number) => Math.max(0, Math.min(most, Math.round(zoom + Math.log2(512 / tileSize))));
