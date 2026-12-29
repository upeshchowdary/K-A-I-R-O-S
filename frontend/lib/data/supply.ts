"use client";
/**
 * Supply outlook adapter: the only module the page reads from. Today the tested record is a file built
 * by scripts/supply/build_outlook.py and committed with its sources and dates. When the backend serves
 * GET /api/v1/regions/{id}/oversupply, return the same `SupplyAnswer` from there; the page stays.
 */
import { useMemo } from "react";
import type { Result, SourceRef } from "@/lib/demo/types";
import raw from "@/data/supply/outlook.json";
import { SUPPLY_CROP_IDS, SUPPLY_CROPS, SUPPLY_DISTRICTS } from "@/lib/supply/crops";
import { supplyOutlook } from "@/lib/supply/outlook";
import { supplyWords, type SupplyWords } from "@/lib/supply/words";
import type { SupplyAnswer, SupplyCropId, SupplyData } from "@/lib/supply/types";
import { todayIST } from "@/lib/data/grow";

export const supplyData = raw as unknown as SupplyData;
export const SUPPLY_REF: SourceRef = { id: "agmarknet", kind: "official-link", name: { en: "AGMARKNET, Directorate of Marketing and Inspection" }, url: "https://agmarknet.gov.in" };

export const supplyChoices = {
  crops: SUPPLY_CROP_IDS.map((id) => ({ id, name: SUPPLY_CROPS[id].name })),
  districts: SUPPLY_DISTRICTS,
  area: supplyData.signs.area,
};

/** the next twelve months in India, this month first: a harvest is ahead or happening now */
export function harvestMonths(today = todayIST()): { value: string; month: number; year: number }[] {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)) - 1;
  return Array.from({ length: 12 }, (_, i) => {
    const month = (m + i) % 12, year = y + Math.floor((m + i) / 12);
    return { value: `${year}-${String(month + 1).padStart(2, "0")}`, month, year };
  });
}

export function useSupplyOutlook(crop: SupplyCropId, district: string | null, month: number): Result<{ answer: SupplyAnswer; words: SupplyWords }> {
  const data = useMemo(() => {
    const answer = supplyOutlook(supplyData, crop, district, month);
    return { answer, words: supplyWords(answer, supplyData) };
  }, [crop, district, month]);
  return { status: data.answer.cls === "INSUFFICIENT_EVIDENCE" ? "insufficient" : "ok", data, source: SUPPLY_REF, asOf: data.answer.record?.fetchedAt ?? supplyData.builtAt, demoOnly: true };
}
