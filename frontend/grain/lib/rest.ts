"use client";
import { useEffect } from "react";
import { aimFor, restFor } from "./resting";
import { getLenis, gsap } from "./stage";

/**
 * The page never stops half-way. A scene names the moments at which its picture is finished (`data-rest`, parts of its own scroll, 0 to 1); between them
 * it is on the way: turning, out of focus, in mist. The first turn of the wheel already sends the page to the next finished moment, as one movement: its speed
 * never jumps, whether it sets off, is hurried on, is turned round or comes to rest. A finger scrolls the page itself; when it lets go the page glides on from the
 * speed it has. Stretches meant for reading (`data-free`) and ordinary sections scroll as usual.
 */
function moments(): { all: number[]; free: [number, number][] } {
  const vh = innerHeight, out: number[] = [], free: [number, number][] = [];
  document.querySelectorAll<HTMLElement>("[data-rest]").forEach((el) => { const top = el.getBoundingClientRect().top + scrollY, travel = Math.max(0, el.offsetHeight - vh); if (el.dataset.free !== undefined) free.push([Math.round(top), Math.round(top + travel)]); for (const p of el.dataset.rest!.split(" ")) out.push(Math.round(top + Number(p) * travel)); });
  return { all: out.sort((a, b) => a - b), free };
}

export function useRest() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // ---- the movement: a weight on a spring that is damped just enough never to swing past
    let x = 0, v = 0, to = 0, stiff = 6, going = false;
    const put = (y: number) => { const l = getLenis(); if (l) l.scrollTo(y, { immediate: true, force: true }); else window.scrollTo(0, y); };
    const step = (_: number, ms: number) => {
      if (!going) return; const dt = ms > 200 ? ms / 1000 : Math.min(0.05, ms / 1000), d = x - to /* a short hitch is smoothed over; a long one is caught up, so the page always arrives on time */, k = v + stiff * d, e = Math.exp(-stiff * dt);
      x = to + (d + k * dt) * e; v = (v - stiff * k * dt) * e;
      if (Math.abs(x - to) < 0.7 && Math.abs(v) < 14) { x = to; going = false; v = 0; gsap.ticker.remove(step); put(x); return; } put(x);
    };
    const go = (target: number, speed = 0) => {
      if (!going) { x = scrollY; v = speed; going = true; gsap.ticker.add(step, false, true); }
      to = target; stiff = Math.min(7.6, Math.max(4.9, 7.9 - (Math.abs(to - x) / innerHeight) * 1.35)); // a long way takes a little longer, a short one is brisk
    };
    const halt = () => { if (going) { going = false; gsap.ticker.remove(step); } };

    // ---- the wheel: known at once where it leads
    let from = 0, want = 0, map: ReturnType<typeof moments> | null = null, last = 0;
    const wheel = (e: WheelEvent) => {
      const on = e.target as HTMLElement | null; if (getLenis()?.isStopped || e.ctrlKey || e.shiftKey || !e.deltaY || on?.closest?.("[data-lenis-prevent], dialog, textarea, select")) return;
      const now = performance.now(), d = e.deltaY * (e.deltaMode === 1 ? 34 : e.deltaMode === 2 ? innerHeight : 1), fresh = now - last > 240 && !going; last = now;
      if (fresh || !map || Math.sign(d) !== Math.sign(want)) { from = going ? (Math.sign(d) > 0 ? Math.max(x, 0) : x) : scrollY; want = 0; map = moments(); }
      want += d; const aim = aimFor(from, want, map.all, innerHeight, map.free);
      if (aim === null) { if (going) { if (Math.abs(to - x) > 2) { e.preventDefault(); e.stopImmediatePropagation(); return; } halt(); } map = null; by = "wheel"; dir = Math.sign(d); wait(); return; }
      e.preventDefault(); e.stopImmediatePropagation(); clearTimeout(timer); by = null;
      if (Math.abs(want) < 5) return;                                                  // a resting finger on a touch pad
      if (!going || aim !== to) go(aim);
    };

    // ---- everything else: the page moves by itself, and is brought home when it is let go
    const HUSH = { wheel: 110, touch: 60, key: 150, link: 60 } as const; type By = keyof typeof HUSH;
    let by: By | null = null, dir = 1, start = scrollY, was = scrollY, at = 0, speed = 0, timer = 0, held = false;
    const settle = () => { if (!by || held || going || document.hidden || document.querySelector("dialog[open]")) return; const m = moments(), t = restFor(scrollY, dir, m.all, innerHeight, start, m.free); by = null; start = scrollY; if (t !== null) go(t, speed); };
    const wait = () => { clearTimeout(timer); if (by) timer = window.setTimeout(settle, HUSH[by]); };
    const scroll = () => { const y = scrollY, now = performance.now(); if (!going) { if (now > at) speed = ((y - was) / Math.max(8, now - at)) * 1000; if (by && y !== was) { dir = Math.sign(y - was); wait(); } } was = y; at = now; };
    const down = () => { halt(); start = scrollY; by = "touch"; held = true; clearTimeout(timer); }, up = () => { held = false; wait(); };
    // the bar at the side of the window: the page waits until it is let go
    const bar = (e: PointerEvent) => { if (e.pointerType === "mouse" && e.clientX >= document.documentElement.clientWidth) { down(); by = "key"; addEventListener("pointerup", up, { once: true }); } };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Tab") { halt(); by = null; clearTimeout(timer); return; }
      const d = { ArrowDown: 90, PageDown: 400, " ": e.shiftKey ? -400 : 400, ArrowUp: -90, PageUp: -400 }[e.key]; if (!d || (e.target as HTMLElement).closest?.("input, textarea, select, button, a, summary, [role=group], [role=slider], dialog")) return;
      const m = moments(), aim = aimFor(going ? to : scrollY, d, m.all, innerHeight, m.free); if (aim !== null) { e.preventDefault(); go(aim); } else { halt(); by = "key"; start = scrollY; }
    };
    // a link to a scene lands at its door, which is still in mist: go in
    const link = (e: MouseEvent) => { if ((e.target as HTMLElement).closest?.("a[href*='#']")) { halt(); setTimeout(() => { by = "link"; dir = 1; start = -1e6; }, 0); } };
    addEventListener("wheel", wheel, { passive: false, capture: true }); addEventListener("scroll", scroll, { passive: true });
    addEventListener("touchstart", down, { passive: true }); addEventListener("touchend", up, { passive: true }); addEventListener("touchcancel", up, { passive: true });
    addEventListener("pointerdown", bar); addEventListener("keydown", key); addEventListener("click", link, true);
    if (location.hash) { by = "link"; start = -1e6; timer = window.setTimeout(settle, 900); }
    return () => { halt(); clearTimeout(timer); removeEventListener("wheel", wheel, true); removeEventListener("scroll", scroll); removeEventListener("touchstart", down); removeEventListener("touchend", up); removeEventListener("touchcancel", up); removeEventListener("pointerdown", bar); removeEventListener("keydown", key); removeEventListener("click", link, true); };
  }, []);
}
