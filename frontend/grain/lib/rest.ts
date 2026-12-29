"use client";
import { useEffect } from "react";
import { glide, pushes, reach, restFor, setOff } from "./resting";
import { frameTime, getLenis, gsap } from "./stage";

/**
 * The page never stops half-way. A scene names the moments at which its picture is finished (`data-rest`, parts of its own scroll, 0 to 1); between them
 * it is on the way: turning, out of focus, in mist. The first turn of the wheel already sends the page to the next finished moment, as one movement: its speed
 * never jumps, whether it sets off, is hurried on, is turned round or comes to rest. A new push on the way is answered at once: it leads one moment further. A finger
 * scrolls the page itself; when it lets go the page glides on from the speed it has. Stretches meant for reading (`data-free`) and ordinary sections scroll as usual.
 */
interface Moments { all: number[]; free: [number, number][] }
function moments(): Moments {
  const vh = innerHeight, out: number[] = [], free: [number, number][] = [];
  document.querySelectorAll<HTMLElement>("[data-rest]").forEach((el) => { const top = el.getBoundingClientRect().top + scrollY, travel = Math.max(0, el.offsetHeight - vh); if (el.dataset.free !== undefined) free.push([Math.round(top), Math.round(top + travel)]); for (const p of el.dataset.rest!.split(" ")) out.push(Math.round(top + Number(p) * travel)); });
  return { all: out.sort((a, b) => a - b), free };
}
/** A new push leads further once this much of the way, or less, is left. */
const ONWARD = 0.25;
/** A finger slower than this, in pixels a second, is not throwing the page. */
const SLOW = 140;
/** Past this many screens the page is not wound through every scene on the way: it goes into the haze and comes out where it was sent. */
const FAR_OFF = 2.6;

export function useRest() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // ---- where the finished moments are: measured once, and again only when the page changes its size
    let known: Moments | null = null; const map = () => (known ??= moments());

    // ---- the movement
    let x = 0, v = 0, to = 0, leg = 1, going = false, was0 = -1;
    const put = (y: number) => { const l = getLenis(); if (l) l.scrollTo(y, { immediate: true, force: true }); else window.scrollTo(0, y); };
    const step = () => {
      if (!going) return; const now = frameTime(), ms = was0 < 0 ? 8 : now - was0; if (ms <= 0) return; was0 = now;
      [x, v] = glide(x, v, to, leg, innerHeight, ms > 200 ? ms / 1000 : Math.min(0.05, ms / 1000)); // a short hitch is smoothed over; a long one is caught up, so the page always arrives on time
      if (Math.abs(x - to) < 0.7 && Math.abs(v) < 14) { x = to; v = 0; going = false; gsap.ticker.remove(step); } put(x);
    };
    const go = (target: number, speed = 0) => {
      target = Math.max(0, Math.min(target, document.documentElement.scrollHeight - innerHeight)); if (!going) { if (Math.abs(target - scrollY) < 1) return; x = scrollY; v = setOff(target - x, speed, innerHeight); was0 = -1; going = true; gsap.ticker.add(step, false, true); }
      if (target !== to || leg < Math.abs(target - x)) leg = Math.abs(target - x); to = target;
    };
    const halt = () => { if (going) { going = false; gsap.ticker.remove(step); } };
    const late = () => Math.abs(to - x) < leg * ONWARD; // most of the way is done
    /** To a place far away, or near. */
    let veil: Animation | null = null;
    const travel = (y: number) => {
      const main = document.querySelector("main"), far = Math.abs(y - scrollY) > FAR_OFF * innerHeight; by = null; clearTimeout(timer); if (!far || !main) { go(y); return; }
      halt(); veil?.cancel(); const out = (veil = main.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: "ease-out", fill: "forwards" }));
      out.onfinish = () => { put(y); setTimeout(() => { if (veil !== out) return; veil = main.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "cubic-bezier(.22, 1, .36, 1)" }); out.cancel(); }, 70); }; // the scene there draws itself first
    };

    // ---- the wheel: known at once where it leads
    let from = 0, want = 0, pushed = false; const push = pushes();
    const wheel = (e: WheelEvent) => {
      const on = e.target as HTMLElement | null; if (getLenis()?.isStopped || e.ctrlKey || e.shiftKey || !e.deltaY || on?.closest?.("[data-lenis-prevent], dialog, textarea, select")) return;
      const d = e.deltaY * (e.deltaMode === 1 ? 34 : e.deltaMode === 2 ? innerHeight : 1), fresh = push(e.timeStamp, Math.abs(d)), turned = want !== 0 && Math.sign(d) !== Math.sign(want); if (fresh) pushed = true;
      if (!going) { if (fresh || turned || !want) { const l = getLenis(); from = l?.isScrolling === "smooth" ? l.targetScroll : scrollY; want = 0; } } else if (turned) { from = x; want = 0; } else if (fresh && late()) { from = to; want = 0; }
      want += d; const m = map(), aim = reach(from, want, m.all, innerHeight, m.free, going);
      if (aim === null) { want = 0; pushed = false; by = "wheel"; dir = Math.sign(d); wait(); return; }
      e.preventDefault(); e.stopImmediatePropagation(); clearTimeout(timer); by = null;
      if (!going && Math.abs(want) < (pushed ? 5 : 60)) return;                        // a resting finger on a touch pad, or the last breath of a scroll that came out of a list
      if (!going || aim !== to) go(aim, performance.now() - at < 40 ? speed : 0);
    };

    // ---- everything else: the page moves by itself, and is brought home when it is let go
    const HUSH = { wheel: 110, touch: 45, key: 150, link: 60 } as const; type By = keyof typeof HUSH;
    let by: By | null = null, dir = 1, start = scrollY, was = scrollY, at = 0, speed = 0, timer = 0, held = false, stand = -1;
    const settle = () => {
      if (!by || held || going || document.hidden || document.querySelector("dialog[open]")) return; const gone = scrollY - start; if (by === "touch" && gone && Math.abs(speed) < SLOW) dir = Math.sign(gone); // a finger trembles as it leaves: where it has been says more than its last pixel
      const m = map(), t = restFor(scrollY, dir, m.all, innerHeight, start, m.free); by = null; start = scrollY; if (t !== null) go(t, speed);
    };
    const wait = () => { clearTimeout(timer); if (by) timer = window.setTimeout(settle, HUSH[by]); };
    const scroll = () => { const y = scrollY, now = performance.now(); if (!going) { if (now > at) speed = ((y - was) / Math.max(8, now - at)) * 1000; if (by && y !== was) { dir = Math.sign(y - was); wait(); } } was = y; at = now; stand = known ? known.all.findIndex((s) => Math.abs(s - y) <= 3) : -1; };
    const down = () => { halt(); start = scrollY; by = "touch"; held = true; clearTimeout(timer); }, up = () => { held = false; if (by === "touch" && (performance.now() - at > 50 || Math.abs(speed) < SLOW)) settle(); else wait(); }; // a finger that was all but still sends the page nowhere: it need not be waited for
    // the bar at the side of the window: the page waits until it is let go. The browser keeps the letting go to itself, so the next move of the hand tells
    const free = (e: PointerEvent) => { if (e.type === "pointermove" && e.buttons) return; removeEventListener("pointerup", free); removeEventListener("pointermove", free); up(); };
    const bar = (e: PointerEvent) => { if (e.pointerType === "mouse" && e.clientX >= document.documentElement.clientWidth) { down(); by = "key"; addEventListener("pointerup", free); addEventListener("pointermove", free, { passive: true }); } };
    const key = (e: KeyboardEvent) => {
      const on = e.target as HTMLElement | null; if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || getLenis()?.isStopped) return;
      if (e.key === "Tab") { halt(); by = null; clearTimeout(timer); return; }
      if (on?.closest?.("input, textarea, select, [contenteditable], [role=slider], dialog, [data-lenis-prevent]") || (e.key === " " && on?.closest?.("button, summary"))) return;
      if (e.key === "Home" || e.key === "End") { e.preventDefault(); travel(e.key === "Home" ? 0 : document.documentElement.scrollHeight - innerHeight); return; }
      const d = { ArrowDown: 90, PageDown: 400, " ": e.shiftKey ? -400 : 400, ArrowUp: -90, PageUp: -400 }[e.key]; if (!d) return;
      if (e.repeat && going && !late()) { e.preventDefault(); return; }                 // a key held down goes from picture to picture, not through all of them at once
      const m = map(), aim = reach(going ? (Math.sign(d) === Math.sign(to - x) ? to : x) : scrollY, d, m.all, innerHeight, m.free, going); if (aim !== null) { e.preventDefault(); clearTimeout(timer); by = null; go(aim); } else { by = "key"; start = scrollY; }
    };
    /** The finished picture behind a link to a scene: its door is still in mist. */
    const inside = (hash: string) => { const el = hash.length > 1 ? document.getElementById(decodeURIComponent(hash.slice(1))) : null; if (!el) return null; const m = map(), y = Math.round(el.getBoundingClientRect().top + scrollY); return restFor(y, 1, m.all, innerHeight, -1e6, m.free) ?? y; };
    const link = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest?.<HTMLAnchorElement>("a[href*='#']"); if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === "_blank" || a.pathname !== location.pathname || a.host !== location.host) return;
      const y = inside(a.hash); if (y === null) return; e.preventDefault(); getLenis()?.start(); if (location.hash !== a.hash) history.pushState(null, "", a.hash); travel(y);
      if (!e.detail) { const el = document.getElementById(decodeURIComponent(a.hash.slice(1)))!; const had = el.hasAttribute("tabindex"); if (!had) el.tabIndex = -1; el.focus({ preventScroll: true }); if (!had) el.addEventListener("blur", () => el.removeAttribute("tabindex"), { once: true }); } // the keys go on from there
    };
    // another size of window, or a zoom: the same picture stays, at its new place
    const measure = () => { const i = stand; known = null; if (i < 0 || going || held || matchMedia("(pointer: coarse)").matches) return; const s = map().all[i]; if (s !== undefined && Math.abs(s - scrollY) > 1) put(s); };
    const ro = new ResizeObserver(measure); ro.observe(document.body);
    addEventListener("resize", measure);
    addEventListener("wheel", wheel, { passive: false, capture: true }); addEventListener("scroll", scroll, { passive: true });
    addEventListener("touchstart", down, { passive: true }); addEventListener("touchend", up, { passive: true }); addEventListener("touchcancel", up, { passive: true });
    addEventListener("pointerdown", bar); addEventListener("keydown", key); addEventListener("click", link, true);
    let first = 0; if (location.hash) first = requestAnimationFrame(() => { first = requestAnimationFrame(() => { const y = inside(location.hash); if (y !== null) put(y); }); });
    return () => {
      halt(); veil?.cancel(); clearTimeout(timer); cancelAnimationFrame(first); ro.disconnect(); removeEventListener("resize", measure); removeEventListener("wheel", wheel, true); removeEventListener("scroll", scroll); removeEventListener("touchstart", down); removeEventListener("touchend", up); removeEventListener("touchcancel", up);
      removeEventListener("pointerdown", bar); removeEventListener("pointerup", free); removeEventListener("pointermove", free); removeEventListener("keydown", key); removeEventListener("click", link, true);
    };
  }, []);
}
