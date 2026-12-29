/** Only these places may be linked or quoted. Government, Reserve Bank and Parliament domains only: a look-alike never passes. */
const GOV = [/(^|\.)gov\.in$/, /(^|\.)nic\.in$/, /^(www\.)?rbi\.org\.in$/, /^sansad\.in$/];
/** the one text read from a copy outside government: the AP Gazette scan kept by the UN's food body */
export const GAZETTE_COPY = "https://faolex.fao.org/docs/pdf/IND216323.pdf";

export function isOfficial(url: string): boolean {
  if (url === GAZETTE_COPY) return true;
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  return u.protocol === "https:" && !u.username && !u.password && !u.port && GOV.some((r) => r.test(u.hostname));
}
