"use client";
/** Small ways of saying things that every farm page needs: land in acres and cents, a job's name, a reading in plain words. */
import { useMemo } from "react";
import { useI18n } from "@/lib/i18n";
import type { Observation } from "@/lib/demo/types";
import { fill, landOf, shortDay } from "../words";
import { readingOf, type Job } from "./data";

export function useSay() {
  const { d } = useI18n();
  return useMemo(() => {
    const t = d.inside.farm;
    const land = (n: number) => landOf(t.units, n);
    const count = (n: number, one: string, many: string) => fill(n === 1 ? one : many, { n });
    const job = (j: Job) => ({ short: d.inside.jobs[j.id]?.short ?? j.title.en, title: d.inside.jobs[j.id]?.title ?? j.title.en, why: d.inside.jobs[j.id]?.note ?? (j.local ? t.jobs.yours : j.reason.en) });
    const reading = (n: Pick<Observation, "type" | "value" | "unit">) => { const id = readingOf(n.type.en); return { id, name: n.value ? (id ? t.readings[id].name : n.type.en) : n.type.en, value: n.value ? `${n.value}${n.unit === "%" ? "%" : n.unit ? ` ${n.unit}` : ""}` : "" }; };
    /** East field, Canal-side field: inside a sentence they start small, whatever the farmer typed stays as it is. */
    const low = (name: string) => (/ field$/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name);
    const day = (iso: string | null) => (iso ? shortDay(iso) : t.none);
    return { t, land, count, job, reading, low, day };
  }, [d]);
}
export const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
