"use client";
import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, Cloud, Radar } from "lucide-react";
import type { SatelliteSceneSummary } from "@/lib/maps/types";

interface Props {
  scenes: SatelliteSceneSummary[];
  date: string;
  onDate: (d: string) => void;
  label: string;
  older: string;
  newer: string;
  failed: boolean;
  failedText: string;
}

const fmtDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

/** Satellite passes as a strip of days, newest on the right, with each pass's cloud cover (or radar). */
export function Timeline({ scenes, date, onDate, label, older, newer, failed, failedText }: Props) {
  const strip = useRef<HTMLDivElement>(null);
  const list = [...scenes].sort((a, b) => a.date.localeCompare(b.date));
  const idx = list.findIndex((s) => s.date === date);

  useEffect(() => {
    strip.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [date]);

  return (
    <div className="atl-timeline" role="radiogroup" aria-label={label}>
      <button type="button" className="atl-icon-btn" disabled={idx <= 0} aria-label={older} onClick={() => idx > 0 && onDate(list[idx - 1]!.date)}>
        <ChevronLeft aria-hidden />
      </button>
      <div className="atl-tl-strip" ref={strip}>
        {list.map((s) => {
          const cloud = s.cloudPct;
          return (
            <button key={s.id} type="button" role="radio" aria-checked={s.date === date} className="atl-tl-day" onClick={() => onDate(s.date)}>
              <span className="atl-tl-date">{fmtDay(s.date)}</span>
              <span className="atl-tl-meta num" data-cloudy={cloud !== null && cloud > 40 ? "1" : undefined}>
                {cloud === null ? <Radar aria-hidden /> : <Cloud aria-hidden />}
                {cloud === null ? "SAR" : `${Math.round(cloud)}%`}
              </span>
            </button>
          );
        })}
      </div>
      <button type="button" className="atl-icon-btn" disabled={idx < 0 || idx >= list.length - 1} aria-label={newer} onClick={() => idx < list.length - 1 && onDate(list[idx + 1]!.date)}>
        <ChevronRight aria-hidden />
      </button>
      {failed && <p className="atl-tl-fail" role="status">{failedText}</p>}
    </div>
  );
}
