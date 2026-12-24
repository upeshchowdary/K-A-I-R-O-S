/** Where the moon is and how much of it is lit: the low-precision lunar series (about half a degree), enough to light a field by. */
const R = Math.PI / 180; const sin = (d: number) => Math.sin(d * R), cos = (d: number) => Math.cos(d * R);
export interface Moon { elevation: number; /** degrees right of south */ azimuth: number; /** 0 new, 1 full */ lit: number; waxing: boolean }
export function moonAt(when: Date, lat: number, lon: number): Moon {
  const d = when.getTime() / 864e5 + 2440587.5 - 2451545; const M = 134.963 + 13.064993 * d, F = 93.272 + 13.22935 * d, D = 297.85 + 12.190749 * d; const Ms = 357.529 + .98560028 * d, sunLon = 280.459 + .98564736 * d + 1.915 * sin(Ms) + .02 * sin(2 * Ms);
  const l = 218.316 + 13.176396 * d + 6.289 * sin(M) + 1.274 * sin(2 * D - M) + .658 * sin(2 * D) - .186 * sin(Ms) + .214 * sin(2 * M), b = 5.128 * sin(F) + .28 * sin(M + F); const e = 23.439;
  const x = cos(b) * cos(l), y = cos(b) * sin(l) * cos(e) - sin(b) * sin(e), z = cos(b) * sin(l) * sin(e) + sin(b) * cos(e); const ra = Math.atan2(y, x) / R, dec = Math.asin(z) / R; const h = 280.46061837 + 360.98564736629 * d + lon - ra;
  const el = Math.asin(sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(h)) / R; const az = Math.atan2(sin(h), cos(h) * sin(lat) - Math.tan(dec * R) * cos(lat)) / R; const age = (((l - sunLon) % 360) + 360) % 360; return { elevation: el, azimuth: az, lit: (1 - cos(age)) / 2, waxing: age < 180 };
}
