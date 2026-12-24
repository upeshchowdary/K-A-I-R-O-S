/** Where things are on the photograph, in its own pixels (3840 x 2880). Traced by eye along the bunds. The sample farm is laid on a real picture of another place, never on the real map. */
export const PHOTO = { w: 3840, h: 2880 } as const;
export type P = readonly [number, number];
const t = (x: number, y: number): P => [1300 + x * 1.0625, 1080 + y * 1.0625];
export const FIELDS: Record<string, P[]> = {
  "fld-north": [t(246, 210), t(682, 216), t(692, 412), t(704, 736), t(366, 716), t(398, 408), t(212, 398)],
  "fld-east": [t(886, 410), t(1062, 400), t(1268, 440), t(1228, 576), t(1210, 602), t(986, 588), t(930, 564), t(886, 556)],
  "fld-canal": [t(746, 564), t(884, 561), t(932, 570), t(988, 594), t(1208, 606), t(1190, 732), t(800, 732), t(762, 722)],
  "fld-palm": [t(548, 766), t(712, 784), t(722, 1038), t(548, 1038)],
};
export const middle = (id: string): P => { const r = FIELDS[id]!; return [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length]; };
/** Roofs that light up in the evening. */
export const ROOFS: P[] = ([[340, 215], [225, 318], [278, 478], [228, 452], [435, 80], [345, 62], [590, 103], [688, 182], [818, 190], [812, 316], [975, 40], [1255, 180], [1568, 240], [1550, 575], [88, 1050], [220, 1140], [372, 1075], [425, 1165], [485, 1098]] as const).map(([x, y]) => [x * 2.4, y * 2.4]);
