"use client";
/** The last good report, kept on this phone: when the government's site does not answer, yesterday's prices with their date are better than nothing. */
import { useEffect, useState } from "react";
import { usePrices } from "@/grain/app/data";
import { marketReport, type MarketReport } from "@/lib/market-report";

const KEY = "kairos-mandi-last";
const read = (): MarketReport | null => { try { const r = marketReport.safeParse(JSON.parse(localStorage.getItem(KEY) ?? "null")); return r.success ? r.data : null; } catch { return null; } };

export function useReport(day: string) {
  const m = usePrices(day);
  const [kept, setKept] = useState<MarketReport | null>(null);
  useEffect(() => { const k = setTimeout(() => setKept(read()), 0); return () => clearTimeout(k); }, []);
  useEffect(() => { if (day === "latest" && m.data?.rows.length) { try { localStorage.setItem(KEY, JSON.stringify(m.data)); } catch { /* the phone is full: the page works without it */ } } }, [day, m.data]);
  // the "latest" reading can take half a minute; after eight seconds the page says so
  const [slow, setSlow] = useState<string | null>(null);
  useEffect(() => { if (m.status !== "loading") return; const k = setTimeout(() => setSlow(day), 8000); return () => clearTimeout(k); }, [m.status, day]);
  const old = !m.data && day === "latest" ? kept : null;
  return { report: m.data ?? old, old: !!old || (!!m.data && m.status === "error"), status: m.status, slow: m.status === "loading" && slow === day, reload: m.reload };
}
