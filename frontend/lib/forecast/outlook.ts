/** Makes one outlook from reported prices and the exported model. Pure: no files, no network, no clock. */
import {
  baseline, cropContext, enough, featureRow, FRESH, HORIZONS, isoDay, lowerBound, ordinal, outOfLine, type Series,
} from "./features";
import { runTrees, type Tree } from "./trees";
import type { Outlook, OutlookPoint } from "./types";

export interface Cell { method: OutlookPoint["method"]; range: [number, number]; covered: number; n: number; same: number; moved: number | null; error: number }
export interface ModelFile {
  version: string; horizons: number[]; trained_to: string; tested: [string, string];
  crops: Record<string, { id: number; seen: [number, number]; cells: (Cell | null)[] }>;
  /** trees[horizon][low | middle | high]; empty for a horizon where the model did not pass */
  trees: Tree[][][];
}
export interface StoredSeries extends Series { market: string; crop: string; variety: string | null; grade: string | null }

const paise = (rupees: number) => Math.round(rupees * 100);

/** Low, middle and high in whole rupees; the ends are rounded outwards, as in the test. The last price is always
 *  inside: the test showed that a range leaving it out does not tell which way the price goes. */
export function quantiles(last: number, logs: [number, number, number], range: [number, number]): [number, number, number] {
  const [a, m, b] = [...logs].sort((p, q) => p - q) as [number, number, number];
  const mid = Math.round(last * Math.exp(m));
  return [
    Math.min(Math.floor(last * Math.exp(a - range[0]) + 1e-6), mid, Math.floor(last)), mid,
    Math.max(Math.ceil(last * Math.exp(b + range[1]) - 1e-6), mid, Math.ceil(last)),
  ];
}

export function makeOutlook(input: {
  model: ModelFile; source: string;
  /** the model's name for this crop, if it has one */
  cropKey: string | undefined;
  series: StoredSeries | undefined; key: Outlook["key"];
  /** every stored series of the same model crop, for the crop-wide figures */
  sameCrop: readonly Series[];
  today: string; unread: string[]; reading: boolean;
}): Outlook {
  const { model, cropKey, series, key, sameCrop, today, unread, reading } = input;
  const base: Outlook = {
    status: "unknown", key, source: input.source, today, last: null, reports: { last28: 0, last90: 0 }, history: [], points: [],
    unread, tested: { from: model.tested[0], to: model.tested[1] }, version: model.version,
  };
  const crop = cropKey === undefined ? undefined : model.crops[cropKey];
  if (!crop || !crop.cells.some(Boolean)) return { ...base, status: "not-tested" };
  // with days of ours still unread, "the mandi did not report" would be a guess: say what we have not read instead
  const refuse = (status: Outlook["status"], more: Partial<Outlook> = {}): Outlook => ({ ...base, ...more, status: !unread.length ? status : reading ? "checking" : "not-read" });
  if (!series?.days.length) return refuse("unknown");

  const now = ordinal(today);
  const end = lowerBound(series.days, now + 1);
  if (!end) return refuse("unknown");
  const lastDay = series.days[end - 1]!, last = series.modal[end - 1]!;
  // a price reported today belongs to the outlook made tomorrow morning
  const issue = Math.max(now, lastDay + 1);
  const from90 = lowerBound(series.days, issue - 89);
  const seen: Partial<Outlook> = {
    last: { date: isoDay(lastDay), modal: paise(last) },
    reports: { last28: end - lowerBound(series.days, issue - 27), last90: end - from90 },
    history: series.days.slice(from90, end).map((d, i) => ({ date: isoDay(d), modal: paise(series.modal[from90 + i]!) })),
  };
  if (issue - lastDay > FRESH) return refuse("old-report", seen);
  if (!enough(series.days, issue)) return refuse("few-reports", seen);
  const ctx = cropContext(sameCrop, issue);
  if (last < crop.seen[0] || last > crop.seen[1] || outOfLine(series, issue, ctx)) return { ...base, ...seen, status: "unusual-price" };

  let x: number[] | null = null;
  const points: OutlookPoint[] = [];
  HORIZONS.forEach((days, h) => {
    const cell = crop.cells[h];
    if (!cell) return;
    let logs: [number, number, number];
    if (cell.method === "MODEL") {
      x ??= [...featureRow(series, issue, ctx), crop.id];
      logs = model.trees[h]!.map((t) => runTrees(t, x!)) as [number, number, number];
    } else {
      const v = Math.log(baseline(cell.method, series, issue, days) / last);
      logs = [v, v, v];
    }
    const [low, mid, high] = quantiles(last, logs, cell.range);
    points.push({ days, date: isoDay(issue + days), low: paise(low), mid: paise(mid), high: paise(high), method: cell.method, covered: cell.covered, checked: cell.n, same: cell.same, moved: cell.moved });
  });
  return { ...base, ...seen, status: "ok", points };
}
