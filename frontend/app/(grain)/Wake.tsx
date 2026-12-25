"use client";
import { useEffect } from "react";
import { wakeBackend } from "@/lib/api/client";

const KEY = "kairos-woke";
/** The backend sleeps when nobody uses it. The first page of a visit wakes it, once the page itself has nothing left to do. */
export function Wake() {
  useEffect(() => {
    const go = () => {
      try { if (sessionStorage.getItem(KEY)) return; sessionStorage.setItem(KEY, "1"); } catch { /* no storage: one more call does no harm */ }
      wakeBackend();
    };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(go, { timeout: 8_000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(go, 2_500);
    return () => clearTimeout(id);
  }, []);
  return null;
}
