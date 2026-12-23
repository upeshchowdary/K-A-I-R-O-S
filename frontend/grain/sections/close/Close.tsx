"use client";
import { useRef } from "react";
import { ramp, mix, useStage, useStill } from "@/grain/lib/stage";
import { Arrow } from "@/grain/ui";
import s from "./close.module.css";

const LINKS: [string, string][] = [["Features", "/features"], ["About", "/about"], ["Open the demo", "/app/today"], ["Where the data comes from", "/app/system"]];

/** All three crops on the farm's blue sheet, late in the day. The question has an answer now. */
export function Close() {
  const root = useRef<HTMLElement>(null); const pic = useRef<HTMLDivElement>(null); const still = useStill();
  useStage(root, (p, on) => { if (on && !still && pic.current) pic.current.style.transform = `scale(${mix(1.14, 1, ramp(p, 0, 1)).toFixed(4)})`; });
  return (
    <>
      <section ref={root} id="close" className={`g-stage ${s.close}`} aria-labelledby="close-h">
        <div className={`g-pin ${s.pin}`}>
          <div ref={pic} className={s.pic}><picture><source media="(max-width: 760px)" srcSet="/grain/close/evening-tall.webp" /><img src="/grain/close/evening-wide.webp" alt="A tomato, a green chilli and a few grains of paddy on a blue tarpaulin in low evening sun." loading="lazy" /></picture></div>
          <div className={s.words}>
            <h2 id="close-h" className="g-display">So, what is your crop worth?</h2>
            <p className="g-lead">That depends on the next decision. Try a few on a sample farm. No sign-up needed.</p>
            <a className="g-btn is-light" href="/app/today">Open the demo <Arrow /></a>
          </div>
        </div>
      </section>
      <footer className={s.foot}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/kairos-logo-480.webp" alt="KAIROS" width={480} height={188} loading="lazy" />
        <nav aria-label="Footer">{LINKS.map(([l, h]) => <a key={l} href={h}><span className="g-line">{l}</span></a>)}</nav>
        <p>KAIROS is a demo. Figures marked Sample belong to an invented farm. Weather: Open-Meteo (CC BY 4.0). Satellite: contains modified Copernicus Sentinel data 2026. Elevation: Copernicus DEM. Support price: Cabinet decision of 13 May 2026.</p>
      </footer>
    </>
  );
}
