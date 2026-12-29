"use client";
/** Place search stays anchored above the map while its results scroll independently. */
import { LocateFixed, MapPin, MapPinned, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { localJson } from "@/lib/api/client";
import { AP_DISTRICTS } from "@/lib/maps/apRegistry";
import type { SearchPlaceResult } from "@/lib/maps/types";
import { useI18n } from "@/lib/i18n";
import { fill } from "../words";
import type { Point } from "./data";
import s from "./find.module.css";

export interface Goal { at: Point; box?: [number, number, number, number]; zoom?: number }
/** A row without a place is "where I am". */
interface Row { id: string; name: string; note?: string; to?: Goal; own?: boolean }
/** "Gudivada, Gudivada Mandal, Andhra Pradesh" says the same thing three times: the mandal is enough here. */
const short = (area: string) => { const parts = area.split(",").map((x) => x.trim()).filter((x) => x && x !== "Andhra Pradesh"); return parts.at(-1) ?? area; };

export function Find({ near, own, onOwn, onGo, onMe }: { near: Point; own: { id: string; name: string; note: string }[]; onOwn: (id: string) => void; onGo: (to: Goal) => void; onMe: () => void }) {
  const t = useI18n().d.inside.maps;
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<SearchPlaceResult[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [on, setOn] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const options = useRef<HTMLUListElement>(null);
  const turn = useRef(0);
  const list = useId();
  const word = q.trim();

  useEffect(() => {
    if (!open || word.length < 2) return;
    const mine = ++turn.current;
    const wait = setTimeout(async () => {
      const r = await localJson<{ results: SearchPlaceResult[] }>(`/api/maps/search?q=${encodeURIComponent(word)}&suggest=1&lat=${near[1].toFixed(3)}&lon=${near[0].toFixed(3)}`).catch(() => null);
      if (mine !== turn.current) return;
      const names = new Set<string>();
      // the same village often comes twice, once as a dot and once as an area
      const hits = (r?.data?.results ?? []).filter((x) => { const key = `${x.label}|${x.subtitle}`; if (names.has(key)) return false; names.add(key); return true; }).slice(0, 5);
      setFound(hits);
      setNote(!r?.ok ? t.findFail : hits.length ? null : fill(t.noMatch, { q: word }));
      setOn(0);
    }, 260);
    return () => clearTimeout(wait);
    // `near` only ranks the answers; moving the map must not search again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word, open]);

  const leave = () => { setOpen(false); input.current?.blur(); };
  const choose = (r: Row | undefined) => { if (!r) return; leave(); if (r.own) onOwn(r.id); else if (r.to) { setQ(r.name); onGo(r.to); } else onMe(); };
  const far = (p: Point) => (p[0] - near[0]) ** 2 + (p[1] - near[1]) ** 2;
  const rows: Row[] = word.length < 2
    ? [
        { id: "me", name: t.here },
        ...own.map((f) => ({ id: f.id, name: f.name, note: f.note, own: true })),
        ...[...AP_DISTRICTS].sort((a, b) => far(a.hqCenter) - far(b.hqCenter)).slice(0, 3).map((x) => ({ id: x.id, name: x.hq, note: fill(t.district, { name: x.name }), to: { at: x.hqCenter, zoom: 13.4 } })),
      ]
    : (found ?? []).map((x) => ({ id: x.id, name: x.label, note: short(x.subtitle), to: { at: x.center, box: x.bbox } }));

  return (
    <div className={s.find} data-open={open || undefined} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <form role="search" onSubmit={(e) => { e.preventDefault(); choose(rows[on]); }}>
        <Search size={19} aria-hidden="true" />
        <input
          ref={input} value={q} placeholder={t.find} aria-label={t.find} role="combobox" aria-expanded={open} aria-controls={open ? list : undefined} aria-autocomplete="list" autoComplete="off" enterKeyHint="search"
          aria-activedescendant={open && rows[on] ? `${list}-${on}` : undefined}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); turn.current++; setFound(null); setNote(null); setOn(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const next = (on + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % Math.max(1, rows.length); setOn(next); options.current?.children[next]?.scrollIntoView({ block: "nearest" }); }
            if (e.key === "Escape") leave();
          }}
        />
        {q && <button type="button" aria-label={t.clear} onClick={() => { turn.current++; setQ(""); setFound(null); setNote(null); input.current?.focus(); }}><X size={16} aria-hidden="true" /></button>}
      </form>
      {open && <div className={s.sheet}>
        <ul ref={options} id={list} role="listbox" aria-label={t.find}>
          {rows.map((r, i) => {
            const Icon = r.own ? MapPinned : r.to ? MapPin : LocateFixed;
            return <li key={r.id} id={`${list}-${i}`} role="option" aria-selected={i === on}
              onPointerMove={() => setOn(i)} onPointerDown={(e) => e.preventDefault()} onClick={() => choose(r)}>
              <Icon size={18} aria-hidden="true" />
              <span className={s.place}><strong>{r.name}</strong>{r.note && <small>{r.note}</small>}</span>
            </li>;
          })}
        </ul>
        {word.length > 1 && (note || found === null) && <p role="status">{note ?? t.searching}</p>}
      </div>}
    </div>
  );
}
