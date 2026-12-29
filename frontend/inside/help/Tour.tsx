"use client";
/** Five things in five short cards, once, for somebody new. Each card stands beside the real button and lights it up. Who is new is settled in lib/mine/device. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/inside/kit";
import { useI18n } from "@/lib/i18n";
import { tourSeen } from "@/lib/mine/device";
import { voiceAvailable } from "@/lib/voice/call";
import { fill } from "../words";
import s from "./tour.module.css";

/** Where each thing stands: the first of these `data-tour` marks that is in sight. On a phone Eye and Ask are behind the + button. */
const STOPS = [{ id: "today", at: ["today"] }, { id: "farm", at: ["farm"] }, { id: "eye", at: ["eye", "add"] }, { id: "call", at: ["call"] }, { id: "text", at: ["chat", "ask", "add"] }] as const;
type Stop = (typeof STOPS)[number];
const find = (stop: Stop) => { for (const name of stop.at) for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) if (el.getClientRects().length) return el; return null; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PAD = 6, GAP = 14, EDGE = 16;

export default function Tour() {
  const t = useI18n().d.inside.tour;
  const [stops, setStops] = useState<Stop[]>([]), [i, setI] = useState(0), [out, setOut] = useState(false);
  const box = useRef<HTMLDialogElement>(null), hole = useRef<HTMLButtonElement>(null), card = useRef<HTMLDivElement>(null);
  const stop = stops[i];
  // the call button shows only where calls work, so that answer comes first; and the page may finish drawing itself.
  // Somebody who has already begun with something, or has a menu open, is left alone: the guide comes when they next open the site
  useEffect(() => {
    let live = true, busy = false; const begun = () => { busy = true; }; addEventListener("pointerdown", begun, true); addEventListener("keydown", begun, true);
    const deaf = () => { removeEventListener("pointerdown", begun, true); removeEventListener("keydown", begun, true); };
    void (async () => { await Promise.race([voiceAvailable(), wait(4000)]); await wait(700); deaf(); if (live && !busy && !document.querySelector("dialog[open], header details[open], header [aria-expanded=true]")) setStops(STOPS.filter(find)); })();
    return () => { live = false; deaf(); };
  }, []);
  useLayoutEffect(() => {
    const d = box.current, h = hole.current, c = card.current; if (!stop || !d || !h || !c) return;
    if (!d.open) { d.showModal(); c.querySelector<HTMLElement>("[data-look=main]")?.focus(); }
    const place = () => {
      const el = find(stop); if (!el) return; el.scrollIntoView({ block: "nearest" }); // the side menu scrolls in a low window
      const r = el.getBoundingClientRect(), w = d.clientWidth, tall = d.clientHeight, cw = c.offsetWidth, ch = c.offsetHeight;
      const beside = w >= 1024 && r.left < w / 4 && r.right + GAP + cw + EDGE < w, within = (v: number, most: number) => Math.max(EDGE, Math.min(v, most - EDGE));
      const x = beside ? r.right + PAD + GAP : within(r.left + r.width / 2 - cw / 2, w - cw);
      const y = beside ? within(r.top - PAD, tall - ch) : r.top < tall / 2 ? r.bottom + PAD + GAP : r.top - PAD - GAP - ch;
      Object.assign(h.style, { left: `${r.left - PAD}px`, top: `${r.top - PAD}px`, width: `${r.width + 2 * PAD}px`, height: `${r.height + 2 * PAD}px` }); c.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
    };
    place();
    const first = requestAnimationFrame(() => { d.dataset.moves = ""; }); // the first card is simply there, the later ones glide
    const size = new ResizeObserver(place), near = find(stop)?.parentElement; if (near) size.observe(near); size.observe(d);
    return () => { cancelAnimationFrame(first); size.disconnect(); };
  }, [stop]);
  if (!stop) return null;
  const last = i === stops.length - 1, words = t.stops[stop.id];
  const end = () => { tourSeen(); setOut(true); setTimeout(() => box.current?.close(), 180); };
  const next = () => (last ? end() : setI(i + 1));
  return (
    <dialog ref={box} className={s.tour} data-out={out || undefined} aria-labelledby="tour-name" aria-describedby="tour-text" onCancel={(e) => { e.preventDefault(); end(); }} onClose={() => { tourSeen(); setStops([]); }}>
      <button ref={hole} type="button" className={s.hole} tabIndex={-1} aria-hidden="true" onClick={next} />
      <div ref={card} className={s.card}>
        <div aria-live="polite"><h2 id="tour-name">{words.name}</h2><div id="tour-text"><p>{words.text}</p>{words.phone && <p className={s.phone}>{words.phone}</p>}</div></div>
        <footer><span>{fill(t.of, { a: i + 1, b: stops.length })}</span>{!last && <Button look="plain" onClick={end}>{t.skip}</Button>}<Button look="main" onClick={next}>{last ? t.end : t.next}</Button></footer>
      </div>
    </dialog>
  );
}
