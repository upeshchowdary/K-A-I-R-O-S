import { describe, expect, it, vi } from "vitest";
import { callControl } from "@/lib/voice/call";
import { looseIntent } from "@/lib/voice/understand";
import { cachedStale } from "@/lib/maps/server/cache";

describe("call control phrases", () => {
  it("ends, repeats and hushes only on short phrases", () => {
    expect(callControl("bye")).toBe("end");
    expect(callControl("సరే బై")).toBe("end");
    expect(callControl("కాల్ ఆపు")).toBe("end");
    expect(callControl("మళ్ళీ చెప్పు")).toBe("repeat");
    expect(callControl("ఆగు")).toBe("hush");
    expect(callControl("stop")).toBe("hush");
    // A request that happens to contain the word is a request.
    expect(callControl("గుంటూరులో మొక్కజొన్న రేటు ఎంత ఉందో మళ్ళీ చెప్పు ఒకసారి")).toBeUndefined();
    expect(callControl("stop spraying reminder for the north field")).toBeUndefined();
  });
});

describe("page names with a misheard verb", () => {
  it("still opens the page", () => {
    expect(looseIntent("మ్యాప్ పెరుగు")).toEqual({ kind: "navigate", route: "/app/maps" });
    expect(looseIntent("మార్కెట్ పేజీ పెరుగు")).toEqual({ kind: "navigate", route: "/app/markets" });
  });
  it("leaves questions to the assistant", () => {
    expect(looseIntent("రేపు వాన పడుతుందా")).toBeUndefined();
    expect(looseIntent("will it rain")).toBeUndefined();
  });
});

describe("stale-while-refresh cache", () => {
  it("answers from the last value while a fresh one loads", async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const load = () => Promise.resolve(++n);
      expect(await cachedStale("t-stale", 1000, 10_000, load)).toBe(1);
      vi.advanceTimersByTime(2000);
      expect(await cachedStale("t-stale", 1000, 10_000, load)).toBe(1); // stale, refresh started
      await Promise.resolve(); await Promise.resolve();
      expect(await cachedStale("t-stale", 1000, 10_000, load)).toBe(2);
      vi.advanceTimersByTime(20_000);
      expect(await cachedStale("t-stale", 1000, 10_000, load)).toBe(3); // too old: waits for fresh
    } finally { vi.useRealTimers(); }
  });
});
