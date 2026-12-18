"use client";
import { useEffect, useLayoutEffect } from "react";

const useIsoLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Workspace runtime: marks <html> with data-ws while a workspace page is open, so the few workspace-only rules
 * (and portalled dialogs) can tell where they are. Page changes are instant; the entrance is in styles/daylight.css.
 */
export function WsRuntime() {
  useIsoLayout(() => {
    const h = document.documentElement;
    h.dataset.ws = "";
    return () => { delete h.dataset.ws; };
  }, []);
  return (
    // runs while the document is parsed, so the first paint already has data-ws; inert on client navigation
    <script suppressHydrationWarning type={typeof window === "undefined" ? "text/javascript" : "text/plain"} dangerouslySetInnerHTML={{ __html: `document.documentElement.dataset.ws=""` }} />
  );
}
