"use client";
/**
 * Pieces of the Today page (app/app/today/page.tsx). Each one draws data the page already holds; none of them
 * computes business figures (those stay in the data adapter).
 */
import Link from "next/link";
import { useEffect, useRef } from "react";
import { CloudRain, ListChecks, Minus, Sun, TrendingDown, TrendingUp, type LucideIcon } from "lucide-react";
import { useI18n, fmt } from "@/lib/i18n";
import { useLiveWeather } from "@/lib/data/live";
import { DEFAULT_POINT } from "@/lib/weather";
import { formatMoney, formatNumber, formatTime } from "@/lib/format";
import { useMotion } from "@/components/layout/Prefs";
import type { CropStage } from "@/lib/demo/types";

type Tone = "stone" | "paddy" | "water" | "amber" | "kumkum";
interface Chip { key: string; href: string; icon: LucideIcon; tone: Tone; text: string }

/**
 * One line under the greeting that says what the day holds, the way a good morning briefing does: open work,
 * the sky for the next 12 hours (live reading) and the market's direction. Each chip opens its page.
 */
export function TodayBrief({ open, high, market }: {
  open: number; high: number; market: { name: string; first: number; last: number; n: number } | null;
}) {
  const { d } = useI18n();
  const t = d.today;
  const { data, status } = useLiveWeather(DEFAULT_POINT.lat, DEFAULT_POINT.lon);
  const chips: Chip[] = [
    { key: "tasks", href: "/app/farm/tasks", icon: ListChecks, tone: high > 0 ? "amber" : "stone", text: high > 0 ? fmt(t.briefTasksHigh, { n: open, h: high }) : fmt(t.briefTasks, { n: open }) },
  ];
  if (data) {
    const now = Date.parse(data.current.time);
    const wet = data.hourly.filter((h) => Date.parse(h.time) > now - 36e5).slice(0, 13).find((h) => (h.rainProb ?? 0) >= 50);
    chips.push(wet
      ? { key: "sky", href: "/app/farm/weather", icon: CloudRain, tone: "water", text: fmt(t.briefRain, { time: formatTime(wet.time, "en") }) }
      : { key: "sky", href: "/app/farm/weather", icon: Sun, tone: "stone", text: t.briefDry });
  }
  if (market && market.first > 0) {
    const pct = ((market.last - market.first) / market.first) * 100;
    const v = { market: market.name, pct: formatNumber(Math.abs(pct), "en", 1), n: market.n };
    chips.push(Math.abs(pct) < 0.5
      ? { key: "mkt", href: "/app/markets", icon: Minus, tone: "stone", text: fmt(t.briefSteady, v) }
      : pct > 0
        ? { key: "mkt", href: "/app/markets", icon: TrendingUp, tone: "paddy", text: fmt(t.briefUp, v) }
        : { key: "mkt", href: "/app/markets", icon: TrendingDown, tone: "kumkum", text: fmt(t.briefDown, v) });
  }
  return (
    <ul className="td-brief" aria-label={t.brief}>
      {chips.map((c) => (
        <li key={c.key}>
          <Link href={c.href} className="td-chip" data-tone={c.tone}>
            <c.icon aria-hidden />
            <span>{c.text}</span>
          </Link>
        </li>
      ))}
      {!data && status === "loading" && <li aria-hidden className="td-chip td-chip-wait" />}
    </ul>
  );
}

/** The paddy season in order; a field's stage is marked on this path. */
export const STAGE_PATH: CropStage[] = ["nursery", "transplanting", "tillering", "panicle", "flowering", "grain-fill", "mature", "harvested"];

/** Nursery to harvest as eight segments, done in green, the current stage half-filled with a marker. */
export function StageTrack({ stage, className = "fd-track" }: { stage: CropStage; className?: string }) {
  const { d } = useI18n();
  const at = STAGE_PATH.indexOf(stage);
  return (
    <ol className={className} aria-label={d.farm.stagePath}>
      {STAGE_PATH.map((s, i) => (
        <li key={s} data-state={at < 0 ? "next" : i < at ? "done" : i === at ? "now" : "next"} aria-current={i === at ? "step" : undefined}>
          <span className="sr-only">{d.farm.stages[s]}</span>
        </li>
      ))}
    </ol>
  );
}

/** One segment per ledger entry: filled where a receipt is verified. Over 24 entries it becomes a plain bar. */
export function VerifiedMeter({ verified, total, label }: { verified: number; total: number; label: string }) {
  if (!total) return null;
  return (
    <div className="vmeter" role="img" aria-label={label} data-bar={total > 24 || undefined} style={{ ["--vm-n" as string]: total, ["--vm-k" as string]: verified / total }}>
      {total <= 24 && Array.from({ length: total }, (_, i) => <i key={i} data-on={i < verified || undefined} />)}
    </div>
  );
}

/**
 * The forecast range for the coming days on one bar, with the last observed price and the sample bid marked on it,
 * so "is the bid inside the range?" reads at a glance. Values in paise.
 */
export function RangeBar({ lo, hi, last, bid, label, lastLabel, bidLabel }: {
  lo: number; hi: number; last?: number; bid?: number; label: string; lastLabel: string; bidLabel: string;
}) {
  const marks = [lo, hi, ...(last !== undefined ? [last] : []), ...(bid !== undefined ? [bid] : [])];
  const min = Math.min(...marks), max = Math.max(...marks), pad = (max - min) * 0.08 || 1;
  const p = (v: number) => `${(((v - (min - pad)) / (max - min + 2 * pad)) * 100).toFixed(2)}%`;
  return (
    <figure className="rbar">
      <figcaption>{label}</figcaption>
      <div className="rbar-track" role="img" aria-label={`${label}: ${formatMoney(lo)} – ${formatMoney(hi)}${last !== undefined ? `; ${lastLabel} ${formatMoney(last)}` : ""}${bid !== undefined ? `; ${bidLabel} ${formatMoney(bid)}` : ""}`}>
        <span className="rbar-range" style={{ left: p(lo), right: `calc(100% - ${p(hi)})` }} />
        {last !== undefined && <span className="rbar-last" style={{ left: p(last) }} title={lastLabel} />}
        {bid !== undefined && <span className="rbar-bid" style={{ left: p(bid) }} title={bidLabel} />}
      </div>
      <div className="rbar-ends num" aria-hidden><span style={{ left: p(lo) }}>{formatMoney(lo)}</span><span style={{ left: p(hi) }}>{formatMoney(hi)}</span></div>
      <p className="rbar-key" aria-hidden>
        {last !== undefined && <span><i className="rbar-k-last" />{lastLabel}</span>}
        {bid !== undefined && <span><i className="rbar-k-bid" />{bidLabel}</span>}
      </p>
    </figure>
  );
}

/** NDVI on its own 0–1 scale, bare soil to dense canopy; the gradient is the legend of the scale, not decoration. */
export function NdviScale({ value }: { value: number }) {
  const { d } = useI18n();
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="ndvi" role="img" aria-label={fmt(d.today.ndviScale, { v: value.toFixed(2) })}>
      <div className="ndvi-bar"><span className="ndvi-mark" style={{ left: `${v * 100}%` }} /></div>
      <div className="ndvi-ends" aria-hidden><span>{d.today.ndviLow}</span><span>{d.today.ndviHigh}</span></div>
    </div>
  );
}

/**
 * Rise-in on first view for cards below the fold. With full motion only; the element is never faded, so text keeps
 * full contrast even before it arrives. Charts inside wipe in at the same moment (CSS keys on data-reveal).
 */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const full = useMotion() === "full";
  useEffect(() => {
    const el = ref.current;
    if (!el || !full) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.92) { el.dataset.reveal = "in"; return; }
    el.dataset.reveal = "wait";
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { el.dataset.reveal = "in"; io.disconnect(); } }, { rootMargin: "0px 0px -8% 0px" });
    io.observe(el);
    return () => { io.disconnect(); delete el.dataset.reveal; };
  }, [full]);
  return ref;
}
