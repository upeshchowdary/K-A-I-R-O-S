/** The one door to the price outlook: the page's API route and Ask KAIROS both come through here. */
import fs from "node:fs";
import path from "node:path";
import { marketDay } from "@/lib/market-report";
import { makeOutlook, type ModelFile, type StoredSeries } from "./outlook";
import { readStore, refresh, seriesKey, storedIn } from "./store";
import { later } from "@/lib/server/keep";
import { isoDay, lowerBound, ordinal } from "./features";
import type { MandiSeries, Outlook } from "./types";

let model: ModelFile | null = null;
const loadModel = () => (model ??= JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ path.join(process.cwd(), "data/forecast/model.json"), "utf8")) as ModelFile);

/** Call before the first question: brings in the days this site has already read, without waiting for new ones. */
export async function ready(now = Date.now()): Promise<void> {
  later(refresh(now));
  await storedIn();
}

/** Answers from what is already here; newer reports load behind it and show in the next answer. */
export function priceOutlook(key: Outlook["key"], now = Date.now()): Outlook {
  later(refresh(now));
  const store = readStore(now);
  const cropKey = store.crops[key.crop];
  return makeOutlook({
    model: loadModel(), source: store.source, key, cropKey,
    series: store.byKey.get(seriesKey(key.market, key.crop, key.variety, key.grade)),
    sameCrop: cropKey ? store.byCrop.get(cropKey) ?? [] : [],
    today: marketDay(0, now), unread: store.unread, reading: store.reading,
  });
}

const LISTED_FOR = 28; // days since the last report

export function mandiSeries(market: string, now = Date.now()): MandiSeries {
  later(refresh(now));
  const store = readStore(now), today = ordinal(marketDay(0, now));
  const series = [...store.byKey.values()].filter((s) => s.market === market && s.days.length && today - s.days.at(-1)! <= LISTED_FOR)
    .map((s) => ({
      crop: s.crop, variety: s.variety, grade: s.grade, last: isoDay(s.days.at(-1)!), modal: Math.round(s.modal.at(-1)! * 100),
      reports: s.days.length - lowerBound(s.days, today - LISTED_FOR),
    }))
    .sort((a, b) => b.reports - a.reports || a.crop.localeCompare(b.crop));
  return { market, series, unread: store.unread, reading: store.reading };
}

/** every stored price series, for finding the one a question is about */
export function outlookSeries(): { series: StoredSeries[]; crops: Record<string, string> } {
  const store = readStore();
  return { series: [...store.byKey.values()], crops: store.crops };
}
