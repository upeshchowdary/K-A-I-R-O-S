"use client";
import { useRef, useState } from "react";
import { CloudRain } from "lucide-react";
import type { LiveWeather } from "@/lib/weather";
import { formatDay, formatNumber } from "@/lib/format";

const IST = "Asia/Kolkata";
const hourOf = (s: string) => new Date(s).toLocaleString("en-IN", { hour: "2-digit", hour12: false, timeZone: IST });
const dayOf = (s: string) => new Date(s).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: IST });

/**
 * The next 48 hours as one chart (Apple Weather's hourly strip, drawn as data): temperature as a line with its
 * values every third hour, rain chance as water bars on the same columns, measured millimetres written above
 * the bar when there is any. Midnight gets a hairline and the day's name. Hover or focus reads one hour.
 */
export function HourlyChart({ hours, label, rainLabel, mmLabel, nowLabel }: {
  hours: LiveWeather["hourly"]; label: string; rainLabel: string; mmLabel: string; nowLabel: string;
}) {
  const [on, setOn] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const temps = hours.map((h) => h.tempC).filter((v): v is number => v !== null);
  if (temps.length < 2) return null;
  const COL = 30, W = hours.length * COL, H = 214, top = 34, lineB = 120, barT = 140, base = 184;
  const lo = Math.floor(Math.min(...temps)) - 1, hi = Math.ceil(Math.max(...temps)) + 1;
  const x = (i: number) => i * COL + COL / 2;
  const y = (v: number) => top + (1 - (v - lo) / Math.max(1, hi - lo)) * (lineB - top);
  const pts = hours.map((h, i) => (h.tempC === null ? null : [x(i), y(h.tempC)] as const)).filter((p): p is readonly [number, number] => !!p);
  const line = pts.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(1)} ${b.toFixed(1)}`).join(" ");
  const area = `${line} L${pts[pts.length - 1]![0].toFixed(1)} ${lineB + 8} L${pts[0]![0].toFixed(1)} ${lineB + 8} Z`;
  const cur = on === null ? null : hours[on];
  const move = (clientX: number) => {
    const r = box.current?.querySelector("svg")?.getBoundingClientRect();
    if (!r) return;
    setOn(Math.max(0, Math.min(hours.length - 1, Math.floor(((clientX - r.left) / r.width) * hours.length))));
  };
  return (
    <div className="hc" ref={box}>
      <div className="hc-scroll" tabIndex={0} role="group" aria-label={label}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") { e.preventDefault(); setOn((v) => Math.min(hours.length - 1, (v ?? -1) + 1)); }
          if (e.key === "ArrowLeft") { e.preventDefault(); setOn((v) => Math.max(0, (v ?? 1) - 1)); }
        }}
        onBlur={() => setOn(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img"
          aria-label={`${label}: ${hours.map((h) => `${dayOf(h.time)} ${hourOf(h.time)}:00 ${h.tempC ?? "–"}°C, ${rainLabel.toLowerCase()} ${h.rainProb ?? "–"}%`).join("; ")}`}
          onPointerMove={(e) => move(e.clientX)} onPointerLeave={() => setOn(null)}>
          <defs>
            <linearGradient id="hc-fade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#0b0c0b" stopOpacity="0.08" /><stop offset="1" stopColor="#0b0c0b" stopOpacity="0" /></linearGradient>
          </defs>
          {hours.map((h, i) => hourOf(h.time) === "00" && i > 0 && (
            <g key={`d${i}`}>
              <line x1={i * COL} x2={i * COL} y1={8} y2={base + 26} className="hc-mid" />
              <text x={i * COL + 6} y={18} className="hc-day">{dayOf(h.time)}</text>
            </g>
          ))}
          {hours.map((h, i) => {
            const p = (h.rainProb ?? 0) / 100;
            return (
              <g key={`b${i}`}>
                {p > 0 && <rect x={x(i) - 7} y={base - p * (base - barT)} width={14} height={p * (base - barT)} rx={4} className="hc-bar" style={{ opacity: 0.35 + p * 0.65 }} />}
                {(h.rainMm ?? 0) >= 0.1 && <text x={x(i)} y={barT - 6} textAnchor="middle" className="hc-mm">{formatNumber(h.rainMm!, "en", 1)}</text>}
              </g>
            );
          })}
          <path d={area} fill="url(#hc-fade)" />
          <path d={line} className="hc-line" pathLength={1} />
          {hours.map((h, i) => h.tempC !== null && i % 3 === 0 && (
            <g key={`t${i}`}>
              <circle cx={x(i)} cy={y(h.tempC)} r={2.6} className="hc-dot" />
              <text x={x(i)} y={y(h.tempC) - 10} textAnchor="middle" className="hc-tv">{Math.round(h.tempC)}°</text>
            </g>
          ))}
          {hours.map((h, i) => i % 3 === 0 && (
            <text key={`h${i}`} x={x(i)} y={base + 20} textAnchor="middle" className="hc-hl">{i === 0 ? nowLabel : hourOf(h.time)}</text>
          ))}
          <line x1={0} x2={W} y1={base} y2={base} className="hc-base" />
          {on !== null && (
            <g className="hc-cursor" aria-hidden>
              <line x1={x(on)} x2={x(on)} y1={26} y2={base} />
              {hours[on]!.tempC !== null && <circle cx={x(on)} cy={y(hours[on]!.tempC!)} r={5} />}
            </g>
          )}
        </svg>
      </div>
      <div className="hc-read" aria-live="polite" data-on={cur ? true : undefined}>
        {cur && (
          <>
            <b className="num">{dayOf(cur.time)} · {hourOf(cur.time)}:00</b>
            <span className="num">{cur.tempC === null ? "—" : `${formatNumber(cur.tempC, "en", 1)}°C`}</span>
            <span className="num hc-r">{rainLabel} {cur.rainProb ?? "—"}%</span>
            <span className="num hc-r">{cur.rainMm === null ? "—" : `${formatNumber(cur.rainMm, "en", 1)} ${mmLabel}`}</span>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Days as rows, each temperature range a bar on one shared scale (Apple Weather's ten-day list). The bar's colour
 * runs from water to amber across the whole scale, so a bar's colour tells its temperature: data, not decoration.
 */
export function DayRanges({ days, selected, onSelect, name, mmLabel, rainLabel }: {
  days: LiveWeather["days"]; selected?: string; onSelect?: (date: string) => void; name: string; mmLabel: string; rainLabel: string;
}) {
  const vals = days.flatMap((x) => [x.tMin, x.tMax]).filter((v): v is number => v !== null);
  if (!vals.length) return null;
  const lo = Math.floor(Math.min(...vals)), hi = Math.ceil(Math.max(...vals)), span = Math.max(1, hi - lo);
  return (
    <ul className="dr" role={onSelect ? "radiogroup" : undefined}>
      {days.map((w) => {
        const a = w.tMin === null ? null : ((w.tMin - lo) / span) * 100;
        const b = w.tMax === null ? null : ((w.tMax - lo) / span) * 100;
        const width = a !== null && b !== null ? Math.max(3, b - a) : 0;
        const row = (
          <>
            <span className="dr-d">{formatDay(w.date, "en")}</span>
            <span className="dr-rain num" data-wet={(w.rainProb ?? 0) >= 30 || undefined}>
              <CloudRain aria-hidden />{w.rainProb === null ? "—" : `${w.rainProb}%`}
              <small>{w.rainMm === null ? "" : `${formatNumber(w.rainMm, "en", 1)} ${mmLabel}`}</small>
            </span>
            <span className="dr-lo num">{w.tMin === null ? "—" : `${Math.round(w.tMin)}°`}</span>
            <span className="dr-track" aria-hidden>
              {a !== null && <i style={{ left: `${a}%`, width: `${width}%`, backgroundSize: `${(100 / width) * 100}% 100%`, backgroundPosition: `${width >= 100 ? 0 : (a / (100 - width)) * 100}% 0` }} />}
            </span>
            <span className="dr-hi num">{w.tMax === null ? "—" : `${Math.round(w.tMax)}°`}</span>
          </>
        );
        return (
          <li key={w.date}>
            {onSelect ? (
              <label className="dr-row" data-checked={w.date === selected || undefined} aria-label={`${formatDay(w.date, "en")}: ${rainLabel} ${w.rainProb ?? "—"}%, ${w.tMin ?? "—"}–${w.tMax ?? "—"}°C`}>
                <input type="radio" name={name} className="sr-only" checked={w.date === selected} onChange={() => onSelect(w.date)} />
                {row}
              </label>
            ) : <div className="dr-row">{row}</div>}
          </li>
        );
      })}
    </ul>
  );
}
