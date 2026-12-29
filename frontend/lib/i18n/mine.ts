import type { Words } from "./pages";

/**
 * The pages say "saved on this phone", which is true in the demo. For somebody with an account it is saved in the account, so there the words
 * are changed in one place. Each pair is a phrase as it stands in the word files; tests/unit/mine-words.test.ts checks that none is left over.
 */
const PAIRS: [RegExp, string][] = [
  [/\b([Ss]aved|[Kk]ept|[Kk]eeps?) on this phone\b/g, "$1 in your account"], [/\bstays? on this phone\b/g, "stays in your account"], [/\bare kept on this phone\b/g, "are kept in your account"], [/\bYour yes is a note on this phone\b/g, "Your yes is a note in your account"],
  [/\bFor now this choice stays in your account and no group is told\b/g, "For now this choice is only noted in your account and no group is told"],
  [/There is no account behind these pages\. Whoever has this phone can see them, and if the browser is cleared they are gone\./g, "What you write down is kept in your account. Only you can see it, on every device you sign in on."],
  [/The sample farm comes back\./g, "Your farm starts again, empty."], [/The sample farm goes back to how it was\./g, ""], [/The sample farm is back\./g, "Your farm is empty."], [/ and brings the sample farm back\b/g, ""],
  [/These go from this phone:/g, "These go from your account, on every device:"], [/What is kept on this phone/g, "What is kept in your account"], [/Everything is kept on this phone only\. Download a copy now and then\./g, "Everything is kept in your account."],
  [/It may have been removed on this phone\./g, "It may have been removed."], [/The photo is no longer on this phone/g, "The photo has not arrived on this device yet"], [/The photo could not be kept in your account\. The lines you type will be\./g, "The photo could not be kept. The lines you type will be."],
  [/, on this phone\./g, ", in your account."], [/kept here on this phone/g, "kept here"],
  [/Kept until you close this window\./g, "Kept in your account."], [/ Nothing is sent to anyone\./g, " Nobody else can see it."],
];
export const say = (x: string) => PAIRS.reduce((s, [from, to]) => s.replace(from, to), x).replace(/ {2,}/g, " ").trimEnd();
const walk = (x: unknown): unknown => (typeof x === "string" ? say(x) : Array.isArray(x) ? x.map(walk) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)])) : x);
let made: { of: Words; to: Words } | null = null;
/** The word files for somebody with an account. */
export const wordsForMine = (d: Words): Words => { if (made?.of !== d) made = { of: d, to: { ...d, inside: walk(d.inside) as Words["inside"] } }; return made!.to; };
