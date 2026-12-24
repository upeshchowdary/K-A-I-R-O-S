"use client";
/** Search. A glass pill; touched, a white sheet opens out of it with places to go. */
import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";
import { localJson } from "@/lib/api/client";
import { AP_DISTRICTS } from "@/lib/maps/apRegistry";
import type { SearchPlaceResult } from "@/lib/maps/types";
import { useI18n } from "@/lib/i18n";
import { fill } from "../words";
import type { Point } from "./data";
import { Sign } from "./icons";
import s from "./find.module.css";

export interface Goal { at: Point; box?: [number, number, number, number]; zoom?: number }
/** A row without a place is "where I am". */
interface Row { id: string; name: string; note?: string; to?: Goal; own?: boolean }
const PILL = 52;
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
  const sheet = useRef<HTMLDivElement>(null);
  const turn = useRef(0);
  const list = useId();
  const word = q.trim();

  // the sheet keeps its natural size; only the window onto it moves
  const seen = useMotionValue(0);
  const tall = useMotionValue(PILL);
  const full = useMotionValue(PILL);
  const clip = useTransform([seen, tall, full], ([o, h, all]: number[]) => `inset(0px calc(${(1 - o!).toFixed(4)} * (100% - var(--pill))) ${Math.max(0, all! - Math.max(PILL, h!)).toFixed(1)}px 0px round 1.625rem)`);
  useEffect(() => {
    const el = sheet.current!;
    const quiet = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const spring = quiet ? { duration: 0 } : ({ type: "spring", stiffness: 360, damping: 34 } as const);
    const grow = () => { full.set(el.offsetHeight); animate(tall, open ? el.offsetHeight : PILL, spring); };
    animate(seen, open ? 1 : 0, spring);
    grow();
    const eye = new ResizeObserver(grow);
    eye.observe(el);
    return () => eye.disconnect();
  }, [open, seen, tall, full]);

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
  const rows: Row[] = word.length < 2 || !found
    ? [
        { id: "me", name: t.here },
        ...own.map((f) => ({ id: f.id, name: f.name, note: f.note, own: true })),
        ...[...AP_DISTRICTS].sort((a, b) => far(a.hqCenter) - far(b.hqCenter)).slice(0, 3).map((x) => ({ id: x.id, name: x.hq, note: fill(t.district, { name: x.name }), to: { at: x.hqCenter, zoom: 13.4 } })),
      ]
    : found.map((x) => ({ id: x.id, name: x.label, note: short(x.subtitle), to: { at: x.center, box: x.bbox } }));

  return (
    <div className={s.find} data-open={open || undefined} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <div className={s.pill} aria-hidden="true" />
      <motion.div ref={sheet} className={s.sheet} style={{ clipPath: clip }}>
        <ul id={list} role="listbox" aria-label={t.find}>
          {rows.map((r, i) => (
            <li key={r.id} id={`${list}-${i}`} role="option" aria-selected={i === on} onPointerEnter={() => setOn(i)} onPointerDown={(e) => e.preventDefault()} onClick={() => choose(r)}>
              {!r.to && !r.own && <Sign name="me" size={20} />}<span>{r.name}</span>{r.note && <small>{r.note}</small>}
            </li>
          ))}
        </ul>
        {note && word.length > 1 && <p role="status">{note}</p>}
      </motion.div>
      <form role="search" onSubmit={(e) => { e.preventDefault(); choose(rows[on]); }}>
        <Sign name="find" />
        <input
          ref={input} value={q} placeholder={t.find} aria-label={t.find} role="combobox" aria-expanded={open} aria-controls={list} aria-autocomplete="list" autoComplete="off" enterKeyHint="search"
          aria-activedescendant={open && rows[on] ? `${list}-${on}` : undefined}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); if (e.target.value.trim().length < 2) { turn.current++; setFound(null); setNote(null); setOn(0); } }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOn((k) => (k + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % Math.max(1, rows.length)); }
            if (e.key === "Escape") leave();
          }}
        />
        {q && <button type="button" aria-label={t.clear} onClick={() => { turn.current++; setQ(""); setFound(null); setNote(null); input.current?.focus(); }}><Sign name="close" size={18} /></button>}
      </form>
    </div>
  );
}
