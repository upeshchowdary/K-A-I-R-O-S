import { beforeEach, describe, expect, it } from "vitest";
import { forgetSpoken, isEcho, rememberSpoken } from "@/lib/voice/echo";

describe("KAIROS hearing itself", () => {
  beforeEach(() => forgetSpoken());
  it("drops its own reply coming back through the microphone, even mis-spelt", () => {
    rememberSpoken("Mangalagiri APMC మార్కెట్‌లో మొక్కజొన్న క్వింటాల్‌కి ₹2,450 పలికింది. ఇది నిన్న Agmarknet రేటు.", 1000);
    expect(isEcho("మార్కెట్ లో మొక్కజొన్న క్వింటాల్ కి పలికింది ఇది నిన్న రేటు", 4000)).toBe(true);
    expect(isEcho("మార్కెట్‌లో మొక్కజొన్న క్వింటాల్‌కి పలికింది", 4000)).toBe(true);
    rememberSpoken("Sure, opening Live Weather.", 5000);
    expect(isEcho("sure opening live weather", 6000)).toBe(true);
  });
  it("keeps the farmer's answer even when it reuses KAIROS's words", () => {
    rememberSpoken("ఏ జిల్లా మొక్కజొన్న రేటు కావాలండి? రాష్ట్రం మొత్తం అని కూడా చెప్పొచ్చు.", 1000);
    expect(isEcho("గుంటూరు", 3000)).toBe(false);
    expect(isEcho("గుంటూరు మొక్కజొన్న రేటు", 3000)).toBe(false);
    expect(isEcho("కాదు కర్నూలు జిల్లా", 3000)).toBe(false);
  });
  it("forgets after a few seconds", () => {
    rememberSpoken("Sure, opening Live Weather.", 0);
    expect(isEcho("sure opening live weather", 13_000)).toBe(false);
  });
});

import { keepFarmerWords } from "@/lib/assistant/server/voice-brain";
describe("the reply keeps the farmer's own words", () => {
  it("puts back a bent crop word and drops brackets", () => {
    expect(keepFarmerWords("పది బస్తాల పడ్డి అమ్మకానికి ఎంత ధర (₹/బస్తా) చెల్లించారు?", "పది బస్తాల వడ్లు అమ్మాను నమోదు చేయి"))
      .toBe("పది బస్తాల వడ్లు అమ్మకానికి ఎంత ధర చెల్లించారు?");
  });
  it("leaves correct and unrelated words alone", () => {
    const ok = "గుంటూరులో మొక్కజొన్న క్వింటాల్‌కి ₹2,450 పలికింది.";
    expect(keepFarmerWords(ok, "గుంటూరు మొక్కజొన్న రేటు")).toBe(ok);
    expect(keepFarmerWords("పది బస్తాల ధర ఎంత?", "పది బస్తాల వడ్లు అమ్మాను")).toBe("పది బస్తాల ధర ఎంత?");
  });
});

import { looseIntent } from "@/lib/voice/understand";
describe("follow-ups that open with a connector", () => {
  it("keeps the price thread for 'and what about yesterday'", () => {
    const last = { district: "Kurnool", period: "latest" as const, crop: "onion" as const };
    expect(looseIntent("and what about yesterday", last)).toEqual({ kind: "market", district: "Kurnool", period: "yesterday", crop: "onion" });
    expect(looseIntent("మరి నిన్న", last)).toMatchObject({ kind: "market", period: "yesterday", crop: "onion" });
    expect(looseIntent("and what about yesterday")).toBeUndefined(); // no thread: the assistant decides
  });
});
describe("no Confirm talk without a proposal", () => {
  it("drops the Confirm sentence when nothing is on screen", async () => {
    const { guardSpokenClaims } = await import("@/lib/assistant/server/voice-brain");
    expect(guardSpokenClaims("నిన్న Kurnool లో onion ₹1,509 ఒక క్వింటల్. స్క్రీన్ మీద చూపించాను, చూసి Confirm నొక్కండి.", "te", 0)).toBe("నిన్న Kurnool లో onion ₹1,509 ఒక క్వింటల్.");
  });
  it("treats a reminder for later as a task, and a fact as memory", async () => {
    const { isLaterJob, transcriptHints } = await import("@/lib/assistant/server/voice-brain");
    expect(isLaterJob("రేపు తూర్పు పొలంలో కలుపు తీయాలి అని గుర్తు పెట్టు")).toBe(true);
    expect(isLaterJob("రేపు నీళ్లు పెట్టాలి అని గుర్తుపెట్టు")).toBe(true);
    expect(isLaterJob("remind me to spray the chilli field tomorrow")).toBe(true);
    expect(isLaterJob("remember to call the dealer")).toBe(true);
    expect(isLaterJob("యూరియాకి నా బడ్జెట్ ఐదు వేల రూపాయలు అని గుర్తుంచుకో")).toBe(false);
    expect(isLaterJob("remember my urea budget is five thousand")).toBe(false);
    expect(isLaterJob("కర్నూలు టమాటా రేటు ఎంత")).toBe(false);
    expect(transcriptHints("రేపు కలుపు తీయాలి అని గుర్తు పెట్టు")).toContain("add_farm_task");
  });
});
