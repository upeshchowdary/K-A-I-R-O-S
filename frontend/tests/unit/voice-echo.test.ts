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
