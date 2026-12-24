"use client";
/**
 * Price outlook adapter: the only module the outlook panel reads from. The numbers come from /api/forecast,
 * which works them out from official mandi reports. While the server is still reading newer reports, the
 * answer is asked for again a few times.
 */
import { useEffect, useState } from "react";
import type { z } from "zod";
import { getLocal } from "@/lib/api/client";
import { mandiSeriesSchema, outlookSchema, type MandiSeries, type Outlook } from "@/lib/forecast/types";

export type OutlookState<T> = { status: "loading" | "ready" | "error"; data: T | null; reload: () => void };

const AGAIN_MS = 15_000, MOST_TRIES = 40;

function useAnswer<T>(path: string | null, schema: z.ZodType<T>, more: (v: T) => boolean): OutlookState<T> {
  const [state, setState] = useState<{ path: string | null; status: OutlookState<T>["status"]; data: T | null }>({ path, status: "loading", data: null });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true, timer = 0, tries = 0;
    const load = async () => {
      try {
        const data = schema.parse(await (await getLocal(path)).json());
        if (!live) return;
        setState({ path, status: "ready", data });
        if (more(data) && ++tries < MOST_TRIES) timer = window.setTimeout(load, AGAIN_MS);
      } catch {
        if (live) setState((s) => ({ path, status: "error", data: s.path === path ? s.data : null }));
      }
    };
    void load();
    return () => { live = false; clearTimeout(timer); };
  }, [path, schema, more, round]);
  const reload = () => setRound((n) => n + 1);
  return state.path === path ? { ...state, reload } : { status: "loading", data: null, reload };
}

const listGrows = (v: MandiSeries) => v.reading && v.unread.length > 0;
const outlookGrows = (v: Outlook) => v.status === "checking" || v.unread.length > 0;

export const useMandiSeries = (market: string) =>
  useAnswer(`/api/forecast?market=${encodeURIComponent(market)}`, mandiSeriesSchema, listGrows);

export function useOutlook(key: Outlook["key"] | null) {
  const path = key && `/api/forecast?${new URLSearchParams(Object.entries(key).filter((e): e is [string, string] => e[1] !== null))}`;
  return useAnswer(path, outlookSchema, outlookGrows);
}
