"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * A thin green line under the top edge while a workspace page is on its way. It starts on a same-origin link
 * click (listened for in the capture phase) and finishes when the new path renders; CSS delays it by 150 ms, so instant changes never show it.
 */
export function RouteProgress() {
  const bar = useRef<HTMLDivElement>(null);
  const path = usePathname();
  const query = useSearchParams();
  useEffect(() => {
    const el = bar.current;
    if (!el || el.dataset.state !== "run") return;
    el.dataset.state = "done";
    const t = window.setTimeout(() => { if (el.dataset.state === "done") delete el.dataset.state; }, 420);
    return () => clearTimeout(t);
  }, [path, query]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      const el = bar.current;
      if (!el) return;
      delete el.dataset.state; void el.offsetWidth; el.dataset.state = "run";
      // a click that turns out not to navigate must not leave the line hanging
      clearTimeout(stuck); stuck = window.setTimeout(() => { if (el.dataset.state === "run") delete el.dataset.state; }, 6000);
    };
    // capture phase: next/link cancels the native click to navigate client-side, so listen before it does
    let stuck = 0;
    document.addEventListener("click", onClick, true);
    return () => { document.removeEventListener("click", onClick, true); clearTimeout(stuck); };
  }, []);
  return <div ref={bar} className="route-progress" aria-hidden />;
}
