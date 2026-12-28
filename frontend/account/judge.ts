/** Small decisions of the sign-in pages, kept apart from the screen. */
export const clean = (email: string) => email.trim().toLowerCase();
export const isEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean(email));

const HOSTS = ["gmail.com", "yahoo.com", "yahoo.co.in", "outlook.com", "hotmail.com", "rediffmail.com", "icloud.com"];
const apart = (a: string, b: string) => { let row = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; } return row[b.length]!; };
/** gmial.com, gmail.con: a code sent there never arrives. Null when the address looks right. */
export function meant(email: string): string | null {
  const [who, host] = clean(email).split("@"); if (!who || !host || HOSTS.includes(host) || !isEmail(email)) return null;
  const near = HOSTS.map((h) => [apart(host, h), h] as const).sort((a, b) => a[0] - b[0])[0]!; return near[0] <= 2 && host[0] === near[1][0] ? `${who}@${near[1]}` : null;
}

const COMMON = /^(password|passw0rd|qwerty|asdf|abcd|iloveyou|welcome|admin|kairos|india|krishna|1234|0000|1111|9876)/i;
export type Strength = "weak" | "fair" | "strong";
/** Length counts most. A phone number, a date, one repeated letter or your own name is weak however long it is; so is anything under ten characters. */
export function strength(p: string, about: string[] = []): Strength {
  const own = about.flatMap((a) => clean(a).split(/[^a-z0-9]+/)).filter((w) => w.length > 2), low = p.toLowerCase();
  const rest = own.reduce((s, w) => s.replaceAll(w, ""), low);
  if (p.length < 10 || /^\d+$/.test(p) || new Set(low).size < 5 || rest.length < 6 || (COMMON.test(p) && p.length < 14)) return "weak";
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z0-9]/].filter((k) => k.test(p)).length;
  return p.length >= 15 || (p.length >= 11 && kinds >= 3) ? "strong" : "fair";
}
export const greeting = (hour: number) => (hour < 12 && hour >= 4 ? "morning" : hour < 16 && hour >= 4 ? "day" : "evening");
