"use client";
import { useLiveWeather } from "@/lib/data/live";
import { DEFAULT_POINT } from "@/lib/weather";
import { SEASON, SUPPORT_PRICE, rupee, type Kind } from "@/grain/lib/facts";
import { Arrow } from "@/grain/ui";
import s from "./board.module.css";

interface Row { ask: string; name: string; href: string; now?: string; kind?: Kind }

/** What a farm asks, and the page that answers. The right-hand column holds today's own answer wherever there is one. */
export function Board() {
  const w = useLiveWeather(DEFAULT_POINT.lat, DEFAULT_POINT.lon); const t = w.data?.current.tempC;
  const groups: { verb: string; rows: Row[] }[] = [
    { verb: "Observe", rows: [
      { ask: "What needs doing first today?", name: "Today", href: "/app/today" },
      { ask: "When can I spray?", name: "Weather", href: "/app/farm/weather", now: typeof t === "number" ? `${Math.round(t)}° at Vijayawada now` : undefined, kind: "live" },
      { ask: "Which field is falling behind?", name: "Maps", href: "/app/maps", now: "Pass of 10 December", kind: "live" },
      { ask: "What is wrong with this leaf?", name: "Eye", href: "/app/eye", now: "One photo" },
    ] },
    { verb: "Decide", rows: [
      { ask: "Which mandi pays more?", name: "Markets", href: "/app/markets", now: `Support price ${rupee(SUPPORT_PRICE.value)}` },
      { ask: "Paddy again, or black gram?", name: "Compare plans", href: "/app/farm/scenarios" },
      { ask: "What else can this field carry?", name: "Grow more", href: "/app/farm/grow" },
      { ask: "Which schemes fit my farm?", name: "Schemes", href: "/app/schemes" },
    ] },
    { verb: "Act", rows: [
      { ask: "Do I need to buy another bag?", name: "Inputs", href: "/app/inputs" },
      { ask: "Can I just ask out loud?", name: "Ask KAIROS", href: "/app/ask", now: "Telugu or English" },
      { ask: "What is waiting for my yes?", name: "Actions", href: "/app/actions" },
    ] },
    { verb: "Verify", rows: [
      { ask: "What did the season leave me?", name: "Money", href: "/app/money", now: `${rupee(SEASON.kept)} kept`, kind: "sample" },
      { ask: "Where did this number come from?", name: "Sources", href: "/app/system", now: "Every figure is marked" },
    ] },
  ];
  return (
    <section id="board" className={s.board} aria-labelledby="board-h">
      <h2 id="board-h" className="g-title">What a farm asks, and where KAIROS answers.</h2>
      {groups.map((g) => (
        <div key={g.verb} className={s.group}>
          <h3>{g.verb}</h3>
          <ul>{g.rows.map((r) => (
            <li key={r.name}><a href={r.href}><span className={s.ask}>{r.ask}</span><span className={s.name}>{r.name}</span><span className={s.now}>{r.now ? (r.kind ? <span className="g-status" data-kind={r.kind}>{r.now}</span> : r.now) : null}</span><Arrow /></a></li>))}</ul>
        </div>))}
    </section>
  );
}
