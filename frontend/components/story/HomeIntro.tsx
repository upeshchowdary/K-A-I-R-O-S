"use client";
/**
 * The first screen of / on white: a live reading from Vijayawada, the brand line set large, the lede and the two
 * actions. Below it the film waits as a framed window (StoryPreview opens it to full bleed as you scroll).
 * Lines rise out of their own masks once, on load; Reduced and Off motion show them still.
 */
import { ArrowDown, ArrowUpRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { LiveReading } from "./v2/LiveReading";

export function HomeIntro({ filmId }: { filmId: string }) {
  const { d } = useI18n();
  const p2 = d.pub2;
  return (
    <section className="hi" aria-labelledby="hi-h">
      <div className="hi-top">
        <LiveReading className="film-live hi-live" />
        <p className="hi-stamp">{p2.stamp}</p>
      </div>
      <h1 id="hi-h" className="hi-h">
        {p2.introTitle.map((line, i) => (
          <span key={line} className="hi-line"><span className="hi-line-in" style={{ animationDelay: `${120 + i * 90}ms` }}>{line}</span></span>
        ))}
      </h1>
      <div className="hi-foot">
        <p className="hi-lede">{p2.introLede}</p>
        <div className="hi-ctas">
          <TactileButton variant="primary" size="lg" href="/app/today">{p2.openDemo}<ArrowUpRight aria-hidden /></TactileButton>
          <TactileButton variant="secondary" size="lg" href={`#${filmId}`}>{p2.watchFilm}<ArrowDown aria-hidden /></TactileButton>
        </div>
      </div>
    </section>
  );
}
