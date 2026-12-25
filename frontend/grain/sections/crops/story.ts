/** The clock of the two-crop scene, in hundredths of a screen scrolled since it began. Every cut is written here once. */
export const AT = {
  /** The thrown grain covers the picture at 42 and has fallen away by 78. */
  covered: 42, curtain: 78,
  tomato: { seen: 104, second: 128, leave: 152 },
  /** The camera is inside the green of the calyx: the cut to the chilli. */
  cut: 202,
  chilli: { seen: 250, second: 292, leave: 366 },
  haze: 362, end: 394,
} as const;
/** Scroll to frame, as straight runs between rests. The fruit all but stops while there is something to read. */
const run = (pts: readonly (readonly [number, number])[], x: number) => { if (x <= pts[0]![0]) return pts[0]![1]; for (let i = 1; i < pts.length; i++) { const [b, fb] = pts[i]!, [a, fa] = pts[i - 1]!; if (x <= b) return fa + ((fb - fa) * (x - a)) / (b - a); } return pts.at(-1)![1]; };
export const tomatoFrame = (x: number) => run([[AT.covered, 0], [106, 29], [150, 37], [AT.cut + 3, 63]], x);
export const chilliFrame = (x: number) => run([[AT.cut - 3, 0], [252, 31], [290, 36.5], [346, 60], [370, 63]], x);

/** 27 July 2023, first grade at Madanapalle: ₹168 a kg (ETV Bharat). 7 September 2023, Pyapili, Nandyal: ₹3 a kg (Telangana Today, 8 September 2023). */
export const TOMATO = { grams: 80, high: { perKg: 168, when: "27 July 2023", where: "Madanapalle" }, low: { perKg: 3, when: "7 September 2023", where: "Pyapili" } } as const;
export const each = (perKg: number) => { const r = (perKg * TOMATO.grams) / 1000; return r < 1 ? `${Math.round(r * 100)} paise` : `₹${Math.round(r)}`; };
/** "Harvesting can be done 75 days after transplanting. First two picking yield green chilli and subsequently yield red ripe fruits." TNAU Agritech Portal, chilli. */
export const CHILLI = { firstPicking: 75 } as const;
