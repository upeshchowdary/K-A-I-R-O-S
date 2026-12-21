import { describe, expect, it } from "vitest";
import { voiceIntent } from "@/lib/voice/policy";
import { districtsIn, looseIntent, teluguDistrict } from "@/lib/voice/understand";

describe("spoken Telugu, English and Tenglish understanding", () => {
  it("reads what IndicConformer writes for Telugu commands", () => {
    expect(voiceIntent("గుంటూరు మొక్కజొన్న ధరలు చూపించు")).toMatchObject({ kind: "market", district: "Guntur", crop: "maize", period: "latest" });
    expect(voiceIntent("నిన్నటి కాకినాడ వరిధరలు")).toMatchObject({ kind: "market", district: "Kakinada", crop: "paddy", period: "yesterday" });
    expect(voiceIntent("గుంటూరులో మక్కల రేటు ఎంత")).toMatchObject({ kind: "market", district: "Guntur", crop: "maize" });
    expect(voiceIntent("మొక్క జొన్న రేటు ఎంత")).toEqual({ kind: "need_district", period: "latest", crop: "maize" });
    expect(voiceIntent("గుంటూరులో మొక్కజొన్న వేటు ఎంత")).toMatchObject({ kind: "market", district: "Guntur", crop: "maize" });
    expect(voiceIntent("గుూరులో మొక్కజొన్న రేటు ఎంతో")).toMatchObject({ kind: "market", district: "Guntur", crop: "maize" });
    expect(voiceIntent("కాకినాడ మొక్కజున్న ధర")).toMatchObject({ kind: "market", district: "Kakinada", crop: "maize" });
    expect(voiceIntent("మొక్క చొన్న రేటు ఎంతో")).toEqual({ kind: "need_district", period: "latest", crop: "maize" });
    // Real outputs of the worker on synthetic clips (2026-12-21), slips included.
    expect(voiceIntent("గుంటూరు మొప్పజొన్న ధరలు చూపించు")).toMatchObject({ kind: "market", district: "Guntur", crop: "maize" });
    expect(voiceIntent("మొకు చొన్న రేటు ఎంత")).toEqual({ kind: "need_district", period: "latest", crop: "maize" });
    expect(voiceIntent("కాకినాడు", undefined, undefined, { period: "latest", crop: "maize" })).toMatchObject({ kind: "market", district: "Kakinada" });
    expect(voiceIntent("మార్కెట్ తెరు")).toMatchObject({ kind: "navigate", route: "/app/markets" });
    expect(voiceIntent("ఓపెన్ మార్కెట్స్")).toMatchObject({ kind: "navigate", route: "/app/markets" });
    expect(voiceIntent("వాతావరణం చూపించు")).toMatchObject({ kind: "navigate", route: "/app/farm/weather" });
    expect(voiceIntent("ఈరోజు విశాఖ టమాటా రేటు")).toMatchObject({ kind: "market", district: "Visakhapatnam", crop: "tomato", period: "today" });
  });
  it("tolerates Whisper's English slips and Tenglish", () => {
    expect(voiceIntent("Show Me The Maize, Prices & Gunter")).toMatchObject({ kind: "market", district: "Guntur", crop: "maize" });
    expect(voiceIntent("Guntur lo maize rate entha")).toMatchObject({ kind: "market", district: "Guntur", crop: "maize" });
    expect(voiceIntent("vizag onion price today")).toMatchObject({ kind: "market", district: "Visakhapatnam", crop: "onion", period: "today" });
    expect(voiceIntent("take me to the weather")).toMatchObject({ kind: "navigate", route: "/app/farm/weather" });
    expect(voiceIntent("mirchi rate entha")).toEqual({ kind: "need_district", period: "latest", crop: "chilli" });
  });
  it("hands compound, negated, write-like and open questions to the assistant", () => {
    for (const s of [
      "గుంటూరు కాకినాడ మొక్కజొన్న ధరలు", "Guntur and Krishna maize prices", "టమాటా అమ్మాను నమోదు చేయి",
      "మార్కెట్ వద్దు", "don't open maps", "నా పొలంలో ఎంత నీరు కావాలి", "should I sell my maize this week",
    ]) expect(voiceIntent(s)).toMatchObject({ kind: "unsupported" });
  });
  it("never fuzzes short names into the wrong district", () => {
    expect(districtsIn("guntakal")).toEqual([]);
    expect(districtsIn("NTR district rates")).toEqual(["NTR"]);
    expect(looseIntent("eluru")).toBeUndefined();
    expect(teluguDistrict("Guntur")).toBe("గుంటూరు");
    expect(teluguDistrict("Bapatla")).toBe("బాపట్ల");
  });
});
