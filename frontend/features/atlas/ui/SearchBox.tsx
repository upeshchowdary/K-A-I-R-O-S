"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { LocateFixed, MapPin, Search, Sprout, X } from "lucide-react";
import { localJson } from "@/lib/api/client";
import { AP_DISTRICTS } from "@/lib/maps/apRegistry";
import type { SearchPlaceResult } from "@/lib/maps/types";

export interface SearchText {
  placeholder: string;
  clear: string;
  searching: string;
  noMatch: string;
  failed: string;
  myLocation: string;
  districts: string;
}

interface Props {
  t: SearchText;
  /** set from outside (the assistant); runs the search and picks the first hit */
  external?: { q: string; seq: number } | null;
  onPick: (hit: SearchPlaceResult) => void;
  onMyLocation: () => void;
  onClear: () => void;
  /** the map's centre, so suggestions rank nearby places first */
  near: [number, number];
}

const districtHit = (dist: (typeof AP_DISTRICTS)[number]): SearchPlaceResult => ({
  id: dist.id,
  label: `${dist.name} district`,
  subtitle: `HQ ${dist.hq} · Andhra Pradesh`,
  kind: "district",
  center: dist.hqCenter,
  bbox: dist.bbox,
  inAgriculturalCoverage: true,
  source: "AP district registry",
});

/** Search as you type (villages, towns, districts, saved fields, or "16.44, 80.57"), with full keyboard support. */
export function SearchBox({ t, external, onPick, onMyLocation, onClear, near }: Props) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<SearchPlaceResult[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const seq = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();

  const run = async (text: string, pickFirst: boolean, suggest = false) => {
    const my = ++seq.current;
    const query = text.trim();
    if (query.length < 2) {
      setResults([]);
      setMessage(null);
      return;
    }
    setBusy(true);
    const qs = suggest ? `&suggest=1&lat=${near[1].toFixed(3)}&lon=${near[0].toFixed(3)}` : "";
    const res = await localJson<{ results: SearchPlaceResult[]; emptyReason?: string }>(`/api/maps/search?q=${encodeURIComponent(query)}${qs}`);
    if (my !== seq.current) return;
    setBusy(false);
    if (!res.ok || !res.data) {
      setResults([]);
      setMessage(t.failed);
      return;
    }
    setResults(res.data.results);
    setActive(0);
    setMessage(res.data.results.length ? null : (res.data.emptyReason ?? t.noMatch.replace("{q}", query)));
    if (pickFirst && res.data.results[0]) {
      pick(res.data.results[0]);
    }
  };

  const pick = (hit: SearchPlaceResult) => {
    setQ(hit.label);
    setOpen(false);
    setResults([]);
    onPick(hit);
  };

  // typing searches after a short pause
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => void run(q, false, true), 280);
    return () => window.clearTimeout(timer);
    // run is recreated each render; the query is what matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, open]);

  useEffect(() => {
    if (!external?.q) return;
    const timer = window.setTimeout(() => {
      setQ(external.q);
      void run(external.q, true);
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [external?.seq]);

  const empty = q.trim().length < 2;
  const items: { key: string; node: ReactNode; onSelect: () => void }[] = empty
    ? [
        {
          key: "me",
          node: (
            <>
              <LocateFixed aria-hidden className="atl-sr-ico atl-sr-ico-me" />
              <span className="atl-sr-main">{t.myLocation}</span>
            </>
          ),
          onSelect: () => {
            setOpen(false);
            onMyLocation();
          },
        },
      ]
    : results.map((r) => ({
        key: r.id,
        node: (
          <>
            {r.kind === "saved_field" || r.kind === "saved_farm" ? <Sprout aria-hidden className="atl-sr-ico" /> : <MapPin aria-hidden className="atl-sr-ico" />}
            <span className="atl-sr-main">
              {r.label}
              {r.subtitle && <span className="atl-sr-sub">{r.subtitle}</span>}
            </span>
          </>
        ),
        onSelect: () => pick(r),
      }));

  return (
    <div
      ref={box}
      className="atl-search"
      data-open={open || undefined}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <form
        className="atl-search-bar"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const hit = results[active];
          if (hit) pick(hit);
          else void run(q, true);
        }}
      >
        <Search aria-hidden className="atl-search-ico" />
        <input
          value={q}
          placeholder={t.placeholder}
          aria-label={t.placeholder}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && items[active] ? `${listId}-${active}` : undefined}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            if (!e.target.value.trim()) {
              setResults([]);
              setMessage(null);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(items.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Escape") {
              setOpen(false);
              (e.target as HTMLInputElement).blur();
            } else if (e.key === "Enter" && empty && items[active]) {
              e.preventDefault();
              items[active]!.onSelect();
            }
          }}
        />
        {busy && <span className="atl-spin" aria-label={t.searching} />}
        {q && !busy && (
          <button
            type="button"
            className="atl-icon-btn"
            aria-label={t.clear}
            onClick={() => {
              setQ("");
              setResults([]);
              setMessage(null);
              onClear();
            }}
          >
            <X aria-hidden />
          </button>
        )}
      </form>

      {open && (
        <div className="atl-search-pop">
          <ul id={listId} role="listbox" className="atl-sr-list" aria-label={t.placeholder}>
            {items.map((it, i) => (
              <li
                key={it.key}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className="atl-sr-item"
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={it.onSelect}
              >
                {it.node}
              </li>
            ))}
          </ul>
          {message && <p className="atl-sr-msg" role="status">{message}</p>}
          {empty && (
            <div className="atl-sr-districts">
              <p className="atl-sr-head">{t.districts}</p>
              <div className="atl-chips">
                {AP_DISTRICTS.map((dist) => (
                  <button key={dist.id} type="button" className="atl-chip" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(districtHit(dist))}>
                    {dist.shortLabel}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
