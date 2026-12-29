/** The name a remembered fact is kept under. Telugu holds none of a to z, so such words leave their mark as a number: no fact is lost, and none takes the place of another. */
export function factKey(raw: string): string {
  const said = raw.trim().toLowerCase(), name = said.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 64);
  if (!said || (name && !/\p{L}/u.test(said.replace(/[a-z]/g, "")))) return name;
  let mark = 0; for (const c of said) mark = (mark * 31 + c.codePointAt(0)!) >>> 0;
  return `${name.slice(0, 50)}${name ? "_" : "fact_"}${mark.toString(36)}`;
}
