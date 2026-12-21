/**
 * Does a small speech-recognition slip mislead the quick path? Every command below is
 * bent in the ways the Telugu model really slips (aspirate and vowel-length swaps,
 * retroflex/dental swaps, a dropped letter, a split or joined word) and each variant
 * must either do the same thing or hand over to the assistant. Doing something else
 * (wrong page, district or crop) is the failure that matters.
 */
import { describe, expect, it } from "vitest";
import { voiceIntent, type Intent } from "@/lib/voice/policy";

const COMMANDS: [string, Partial<Intent> & { kind: Intent["kind"] }][] = [
  ["గుంటూరు మిర్చి రేటు ఎంత", { kind: "market", district: "Guntur", crop: "chilli" } as never],
  ["కర్నూలు లో ఉల్లి ధర చెప్పు", { kind: "market", district: "Kurnool", crop: "onion" } as never],
  ["నిన్న కృష్ణా జిల్లా పత్తి రేటు", { kind: "market", district: "Krishna", crop: "cotton", period: "yesterday" } as never],
  ["ఈరోజు నెల్లూరు వరి ధరలు", { kind: "market", district: "Sri Potti Sriramulu Nellore", crop: "paddy", period: "today" } as never],
  ["కాకినాడ మొక్కజొన్న రేటు ఎంత", { kind: "market", district: "Kakinada", crop: "maize" } as never],
  ["విశాఖ టమాటా ధర", { kind: "market", district: "Visakhapatnam", crop: "tomato" } as never],
  ["ప్రకాశం జిల్లా మిర్చి ధర", { kind: "market", district: "Prakasam", crop: "chilli" } as never],
  // Groundnut is not one of the quick-path crops: the assistant must answer it, not "all crops".
  ["అనంతపురం వేరుశనగ రేటు", { kind: "unsupported" }],
  ["వాతావరణం చూపించు", { kind: "navigate", route: "/app/farm/weather" } as never],
  ["మ్యాప్ తెరువు", { kind: "navigate", route: "/app/maps" } as never],
  ["మార్కెట్ పేజీ ఓపెన్ చెయ్యి", { kind: "navigate", route: "/app/markets" } as never],
  ["ఖర్చులు చూపించు", { kind: "navigate", route: "/app/money/ledger" } as never],
  ["పనులు చూపెట్టు", { kind: "navigate", route: "/app/farm/tasks" } as never],
  ["పథకాలు తెరువు", { kind: "navigate", route: "/app/schemes" } as never],
  ["ఎరువులు చూపించు", { kind: "navigate", route: "/app/inputs" } as never],
  ["డబ్బు పేజీ", { kind: "navigate", route: "/app/money" } as never],
];

const PAIRS: [string, string][] = [
  ["ఖ", "క"], ["ఘ", "గ"], ["ఛ", "చ"], ["ఝ", "జ"], ["ఠ", "ట"], ["ఢ", "డ"], ["థ", "త"], ["ధ", "ద"], ["ఫ", "ప"], ["భ", "బ"],
  ["ా", ""], ["ి", "ీ"], ["ు", "ూ"], ["ె", "ే"], ["ొ", "ో"], ["ణ", "న"], ["ళ", "ల"], ["శ", "స"], ["ష", "శ"], ["ం", "న్"],
];

/** Every single-slip variant of a sentence. */
export function slips(text: string): string[] {
  const out = new Set<string>();
  const chars = [...text];
  for (const [a, b] of PAIRS) for (const [from, to] of [[a, b], [b, a]] as const) {
    if (!from) continue;
    let i = text.indexOf(from);
    while (i >= 0) { out.add(text.slice(0, i) + to + text.slice(i + from.length)); i = text.indexOf(from, i + 1); }
  }
  // A dropped letter, inside a word (the first letter is rarely lost).
  chars.forEach((c, i) => { if (i > 0 && c !== " " && chars[i - 1] !== " ") out.add(chars.slice(0, i).join("") + chars.slice(i + 1).join("")); });
  // A long word split in two, and two words joined.
  const words = text.split(" ");
  words.forEach((w, i) => {
    const cs = [...w];
    if (cs.length >= 6) out.add([...words.slice(0, i), cs.slice(0, 3).join("") + " " + cs.slice(3).join(""), ...words.slice(i + 1)].join(" "));
    if (i < words.length - 1) out.add([...words.slice(0, i), w + words[i + 1], ...words.slice(i + 2)].join(" "));
  });
  out.delete(text);
  return [...out];
}

function grade(got: Intent, want: Partial<Intent> & { kind: Intent["kind"] }): "same" | "handoff" | "asks" | "wrong" {
  if (got.kind === "unsupported") return want.kind === "unsupported" ? "same" : "handoff";
  if (got.kind === "need_district" && want.kind === "market") return "asks";
  const g = got as Record<string, unknown>;
  return Object.entries(want).every(([k, v]) => g[k] === v) ? "same" : "wrong";
}

describe("quick path under speech slips", () => {
  it("never lets a one-letter slip open the wrong page or price", () => {
    const tally = { same: 0, handoff: 0, asks: 0, wrong: 0 };
    const wrong: string[] = [];
    for (const [text, want] of COMMANDS) {
      expect(grade(voiceIntent(text), want), `${text} → ${JSON.stringify(voiceIntent(text))}`).toBe("same");
      for (const variant of slips(text)) {
        const verdict = grade(voiceIntent(variant), want);
        tally[verdict]++;
        if (verdict === "wrong") wrong.push(`${variant} → ${JSON.stringify(voiceIntent(variant))}`);
      }
    }
    const total = Object.values(tally).reduce((a, b) => a + b, 0);
    console.log(`slip variants: ${total} · same ${tally.same} (${Math.round(100 * tally.same / total)}%) · handed to assistant ${tally.handoff} · asked ${tally.asks} · wrong ${tally.wrong}`);
    if (wrong.length) console.log(wrong.slice(0, 40).join("\n"));
    expect(wrong).toEqual([]);
  });
  it("rarely misleads even with two slips in one sentence", () => {
    const tally = { same: 0, handoff: 0, asks: 0, wrong: 0 };
    const wrong: string[] = [];
    for (const [text, want] of COMMANDS) {
      const once = slips(text);
      // Every 7th one-slip variant, bent again: a deterministic sample of two-slip sentences.
      for (const v of once.filter((_, i) => i % 7 === 0)) for (const variant of slips(v)) {
        const verdict = grade(voiceIntent(variant), want);
        tally[verdict]++;
        if (verdict === "wrong") wrong.push(`${variant} → ${JSON.stringify(voiceIntent(variant))}`);
      }
    }
    const total = Object.values(tally).reduce((a, b) => a + b, 0);
    console.log(`two-slip variants: ${total} · same ${tally.same} (${Math.round(100 * tally.same / total)}%) · handed to assistant ${tally.handoff} · asked ${tally.asks} · wrong ${tally.wrong} (${(100 * tally.wrong / total).toFixed(2)}%)`);
    if (wrong.length) console.log(wrong.slice(0, 25).join("\n"));
    expect(tally.wrong / total).toBeLessThan(0.005);
  }, 60_000);
});

import { guardSpokenClaims } from "@/lib/assistant/server/voice-brain";
describe("spoken replies never claim a write", () => {
  it("turns a claim into 'on screen, tap Confirm' when a proposal exists", () => {
    expect(guardSpokenClaims("సరే, ఈరోజు కూలీలకు 2000 రూపాయల ఖర్చు రాసుకున్నాం.", "te", 1)).toContain("Confirm");
    expect(guardSpokenClaims("సరే, టాస్క్ జోడించాను.", "te", 1)).toContain("స్క్రీన్");
    expect(guardSpokenClaims("Done, I've added the expense.", "en", 1)).toBe("Okay, it's on screen. Have a look and tap Confirm.");
  });
  it("admits nothing was written when no proposal exists", () => {
    expect(guardSpokenClaims("పది బస్తాల వడ్లు అమ్మిన రికార్డు సృష్టించాను.", "te", 0)).toContain("ఇంకా ఏదీ రాయలేదండి");
  });
  it("leaves honest replies alone", () => {
    const ok = "సరేనండి, స్క్రీన్ మీద పెట్టా. చూసి Confirm నొక్కండి.";
    expect(guardSpokenClaims(ok, "te", 1)).toBe(ok);
    expect(guardSpokenClaims("గుంటూరులో మిర్చి ₹14,000 పలికింది.", "te", 0)).toBe("గుంటూరులో మిర్చి ₹14,000 పలికింది.");
  });
});

import { transcriptHints } from "@/lib/assistant/server/voice-brain";
describe("hints for the assistant", () => {
  it("names the district and the farmer's own crop word, and the repaired text", () => {
    expect(transcriptHints("పది బస్తాల వడ్లు అమ్మాను")).toContain('crop paddy ("వడ్లు")');
    expect(transcriptHints("గుంటూరు మిర్చి రెటు ఎంత")).toMatch(/probably "గుంటూరు మిర్చి రేటు ఎంత".*district Guntur.*crop chilli/u);
  });
});
