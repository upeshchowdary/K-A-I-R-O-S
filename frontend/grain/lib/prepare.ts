import { UPRIGHT, touch } from "./stage";

interface Job { el: HTMLElement; go: () => Promise<void> }
const jobs: Job[] = []; let moved = -1e9, pumping = false, watching = false, held = false;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Nobody has scrolled for `ms`. */
export const resting = (ms: number) => performance.now() - moved > ms;
/** The page has settled after loading and nobody is scrolling. */
const calm = async () => { while (performance.now() < 2600 || performance.now() - moved < 700 || document.hidden) await wait(150); };

async function pump() {
  if (pumping) return; pumping = true;
  while (jobs.length) { await calm(); jobs.sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)); try { await jobs.shift()?.go(); } catch { /* a scene that cannot start must not keep the later ones waiting */ } await wait(120); }
  pumping = false;
}

/**
 * Runs a scene's heavy start-up (graphics contexts, programs, textures) while the reader is still on an earlier screen and at rest, one scene
 * at a time in the order of the story. If the scene comes near first, it runs then. Phones only do the latter: their data and memory are dearer.
 */
export function prepare(el: HTMLElement, run: () => Promise<void>, margin = "200% 0px", near = "60% 0px"): () => void {
  if (!watching) { watching = true; addEventListener("scroll", () => { moved = performance.now(); }, { passive: true }); for (const [type, on] of [["touchstart", true], ["touchend", false], ["touchcancel", false]] as const) addEventListener(type, (e) => { held = on; moved = performance.now(); if (on) for (const end of ["touchend", "touchcancel"]) e.target?.addEventListener(end, () => { held = false; moved = performance.now(); }, { once: true, passive: true }); }, { passive: true }); } // asked of the thing touched as well: if it is replaced under the finger, the page never hears the end

  let begun = false, close = false; const go = async () => { if (begun) return; begun = true; io.disconnect(); door.disconnect(); await run(); };
  // on its way, but not here yet: it waits for the page to come to rest, so that no scroll is held up by it; at the door it waits no longer
  const io = new IntersectionObserver(async ([e]) => { if (!e?.isIntersecting) return; io.disconnect(); while (!close && !begun && (performance.now() < 2600 || held || performance.now() - moved < (touch() ? 260 : 140))) await wait(40); go().catch(() => {}); }, { rootMargin: margin }), door = new IntersectionObserver(([e]) => { if (e?.isIntersecting) close = true; }, { rootMargin: near }); io.observe(el); door.observe(el);
  const job = { el, go }; if (!matchMedia(UPRIGHT).matches) { jobs.push(job); void pump(); }
  return () => { begun = true; io.disconnect(); door.disconnect(); const i = jobs.indexOf(job); if (i >= 0) jobs.splice(i, 1); };
}
