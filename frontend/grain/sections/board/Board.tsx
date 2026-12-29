"use client";
import { useEffect, useRef, useState } from "react";
import { useLiveWeather } from "@/lib/data/live";
import { DEFAULT_POINT } from "@/lib/weather";
import { SEASON, SUPPORT_PRICE, rupee, type Kind } from "@/grain/lib/facts";
import { Arrow } from "@/grain/ui";
import s from "./board.module.css";

interface Row { shot: string; ask: string; name: string; href: string; now?: string; kind?: Kind }

/**
 * What a farm asks, and the page that answers. Beside the questions stands the real page (photographed by scripts/board-shots.mjs):
 * the one for the question in the middle of the screen, or under the hand. Under a question is today's own answer wherever there is one.
 */
export function Board() {
  const w = useLiveWeather(DEFAULT_POINT.lat, DEFAULT_POINT.lon); const t = w.data?.current.tempC;
  const groups: { verb: string; rows: Row[] }[] = [
    { verb: "Observe", rows: [
      { shot: "today", ask: "What needs doing first today?", name: "Today", href: "/app/today" },
      { shot: "weather", ask: "When can I spray?", name: "Weather", href: "/app/farm/weather", now: typeof t === "number" ? `${Math.round(t)}° at Vijayawada now` : undefined, kind: "live" },
      { shot: "maps", ask: "Which field is falling behind?", name: "Maps", href: "/app/maps", now: "The newest clear picture", kind: "live" },
      { shot: "eye", ask: "What is wrong with this leaf?", name: "Eye", href: "/app/eye", now: "One photo" },
    ] },
    { verb: "Decide", rows: [
      { shot: "markets", ask: "Which mandi pays more?", name: "Markets", href: "/app/markets", now: `Support price ${rupee(SUPPORT_PRICE.value)} a quintal` },
      { shot: "scenarios", ask: "Paddy again, or black gram?", name: "Compare plans", href: "/app/farm/scenarios" },
      { shot: "grow", ask: "What else can this field carry?", name: "Grow more", href: "/app/farm/grow" },
      { shot: "schemes", ask: "Which schemes fit my farm?", name: "Schemes", href: "/app/schemes" },
    ] },
    { verb: "Act", rows: [
      { shot: "inputs", ask: "Do I need to buy another bag?", name: "Inputs", href: "/app/inputs" },
      { shot: "ask", ask: "Can I just ask out loud?", name: "Ask KAIROS", href: "/app/ask", now: "Telugu or English" },
      { shot: "actions", ask: "What is waiting for my yes?", name: "Actions", href: "/app/actions" },
    ] },
    { verb: "Verify", rows: [
      { shot: "money", ask: "What did the season leave me?", name: "Money", href: "/app/money", now: `${rupee(SEASON.kept)} kept`, kind: "sample" },
      { shot: "system", ask: "Where did this number come from?", name: "Sources", href: "/app/system", now: "Every figure is marked" },
    ] },
  ];
  const list = useRef<HTMLDivElement>(null); const [read, setRead] = useState("today"), [held, setHeld] = useState<string | null>(null), [seen, setSeen] = useState<string[]>(["today"]);
  const on = held ?? read;
  // Only the pages that were shown are fetched, and the last few stay underneath while the next one is drawn over them.
  const show = (shot: string) => setSeen((v) => [...v.filter((x) => x !== shot), shot]);
  useEffect(() => {
    const el = list.current; if (!el || !matchMedia("(min-width: 1000px)").matches) return;
    const io = new IntersectionObserver((all) => { const hit = all.find((e) => e.isIntersecting); const shot = (hit?.target as HTMLElement | undefined)?.dataset.shot; if (shot) { setRead(shot); show(shot); } }, { rootMargin: "-46% 0px -46% 0px" });
    el.querySelectorAll("[data-shot]").forEach((r) => io.observe(r)); return () => io.disconnect();
  }, []);
  const take = (shot: string | null) => { setHeld(shot); show(shot ?? read); };
  return (
    <section id="board" data-rest="0 1" data-free="" className={s.board} aria-labelledby="board-h">
      <h2 id="board-h" className="g-title">What a farm asks, and where KAIROS answers.</h2>
      <div className={s.two}>
        <div ref={list} onPointerLeave={(e) => { if (e.pointerType === "mouse") take(null); }}>
          {groups.map((g) => (
            <div key={g.verb} className={s.group}>
              <h3>{g.verb}</h3>
              <ul>{g.rows.map((r) => (
                <li key={r.name} data-shot={r.shot}><a href={r.href} data-on={on === r.shot || undefined} onPointerEnter={(e) => { if (e.pointerType === "mouse") take(r.shot); }} onFocus={() => take(r.shot)} onBlur={() => take(null)}>
                  <span className={s.ask}>{r.ask}</span><Arrow />
                  <span className={s.name}>{r.name}{r.now ? <span className={s.now}>{r.kind ? <span className="g-status" data-kind={r.kind}>{r.now}</span> : r.now}</span> : null}</span>
                </a></li>))}</ul>
            </div>))}
        </div>
        <div className={s.side} aria-hidden="true"><div className={s.window}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {seen.map((shot) => <img key={shot} src={`/grain/board/${shot}.webp`} width={1400} height={1050} alt="" loading="lazy" decoding="async" />)}
        </div></div>
      </div>
    </section>
  );
}
