import { describe, expect, it } from "vitest";
import { clean, greeting, isEmail, meant, strength } from "@/account/judge";
import { safeTo } from "@/lib/auth/client";

describe("sign-in: small decisions", () => {
  it("offers the address that was probably meant, and leaves good ones alone", () => {
    expect(meant("ravi@gmial.com")).toBe("ravi@gmail.com"); expect(meant("ravi@gmail.con")).toBe("ravi@gmail.com"); expect(meant("ravi@redifmail.com")).toBe("ravi@rediffmail.com");
    for (const ok of ["ravi@gmail.com", "ravi@yahoo.co.in", "ravi@rgukt.ac.in", "ravi@mail.com", "ravi@", "ravi"]) expect(meant(ok)).toBeNull();
  });
  it("reads an address the way people type it", () => { expect(clean("  Ravi@Gmail.com ")).toBe("ravi@gmail.com"); expect(isEmail("a@b")).toBe(false); expect(isEmail("a b@c.in")).toBe(false); expect(isEmail("a@c.in")).toBe(true); });
  it("calls guessable passwords weak, however long", () => {
    for (const p of ["paddy123", "9848012345", "aaaaaaaaaaaaaaaa", "password2026", "01011990", "ravikumar1"]) expect(strength(p, ["Ravi Kumar"]), p).toBe("weak");
    expect(strength("blue canal gate")).toBe("strong"); expect(strength("canal gate")).toBe("fair");
  });
  it("greets by the clock", () => { expect([5, 13, 18, 2].map(greeting)).toEqual(["morning", "day", "evening", "evening"]); });
  it("goes only to a farm page of this site after signing in", () => {
    expect(safeTo("/app/maps")).toBe("/app/maps"); for (const bad of ["https://evil.example", "//evil.example", "/app/../../x", "/app//evil.example?x", "javascript:alert(1)", "/about", "", null]) expect(safeTo(bad), String(bad)).toMatch(/^\/app\//);
    expect(safeTo("https://evil.example")).toBe("/app/today");
  });
});
