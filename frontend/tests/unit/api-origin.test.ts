import { describe, expect, it } from "vitest";
import { connectSrcFor, parseApiOrigin, resolveApiOrigin } from "@/lib/api/origin";

const ok = (raw: string, production = true) => parseApiOrigin(raw, production);

describe("API origin validation", () => {
  it("accepts an exact https origin and normalises a trailing slash", () => {
    expect(ok("https://api.example.test")).toEqual({ status: "ok", origin: "https://api.example.test" });
    expect(ok("https://api.example.test/")).toEqual({ status: "ok", origin: "https://api.example.test" });
    expect(ok("https://api.example.test:8443")).toEqual({ status: "ok", origin: "https://api.example.test:8443" });
  });
  it("treats empty or missing as not configured, never as a guess", () => {
    expect(ok("")).toEqual({ status: "not_configured" });
    expect(parseApiOrigin(undefined, true)).toEqual({ status: "not_configured" });
    expect(resolveApiOrigin(undefined, true)).toEqual({ status: "not_configured" });
  });
  it.each([
    ["wildcard", "https://*.example.test"],
    ["credentials", "https://user:pw@api.example.test"],
    ["path", "https://api.example.test/api/v1"],
    ["query", "https://api.example.test?x=1"],
    ["fragment", "https://api.example.test#x"],
    ["bare query mark", "https://api.example.test/?"],
    ["malformed", "not a url"],
    ["other scheme", "ftp://api.example.test"],
    ["javascript scheme", "javascript:alert(1)"],
    ["whitespace inside", "https://api .example.test"],
  ])("rejects %s", (_n, raw) => {
    expect(ok(raw).status).toBe("invalid");
  });
  it("allows plain http only for loopback and only outside production", () => {
    expect(ok("http://localhost:8000", false)).toEqual({ status: "ok", origin: "http://localhost:8000" });
    expect(ok("http://127.0.0.1:8000", false).status).toBe("ok");
    expect(ok("http://localhost:8000", true).status).toBe("invalid");
    expect(ok("http://api.example.test", false).status).toBe("invalid");
  });
  it("falls back to the local API in development only", () => {
    expect(resolveApiOrigin(undefined, false)).toEqual({ status: "ok", origin: "http://127.0.0.1:8000" });
    expect(resolveApiOrigin("http://bad.example.test", false).status).toBe("invalid");
  });
});

describe("CSP connect-src", () => {
  it("adds exactly the validated origin and nothing else", () => {
    expect(connectSrcFor(ok("https://api.example.test"))).toBe("'self' data: blob: https://api.example.test");
  });
  it("stays same-origin when the API is not configured or invalid", () => {
    expect(connectSrcFor(ok(""))).toBe("'self' data: blob:");
    expect(connectSrcFor(ok("https://*.example.test"))).toBe("'self' data: blob:");
  });
});
