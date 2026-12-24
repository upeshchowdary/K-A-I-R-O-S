"use client";
/** What helps on the farm at the stage its crop is in today: one card first, three more beside it. */
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { fmt, useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import type { Card, FieldSeason } from "@/lib/data/knowledge";
import { Picture, ProofMeter } from "./bits";

export function fieldSentence(f: FieldSeason, d: ReturnType<typeof useI18n>["d"], locale: Parameters<typeof lt>[1]): string {
  const t = d.know;
  const v = { field: lt(f.name, locale), crop: f.crop ? t.crops[f.crop].toLowerCase() : "", day: f.day ?? 0 };
  if (!f.crop) return fmt(t.nowEmpty, v);
  if (f.overdue) return fmt(t.nowOld, v);
  return fmt(f.day === null ? t.nowPlain : f.transplanted ? t.nowOnT : t.nowOn, v);
}

export function UsefulNow({ cards, field }: { cards: Card[]; field: FieldSeason | null }) {
  const { d, locale } = useI18n();
  const lead = cards[0];
  if (!lead) return null;
  return (
    <section className="kl-now" aria-labelledby="kl-now-h">
      <div className="kl-now-head">
        <h2 id="kl-now-h" className="kl-h">{d.know.now}</h2>
        {field && <p className="meta">{fieldSentence(field, d, locale)} {d.know.nowSample}</p>}
      </div>
      <div className="kl-now-grid">
        <Link className="kl-lead" href={`/app/knowledge/${lead.p.id}`}>
          <Picture c={lead} sizes="lead" />
          <div className="kl-lead-b">
            <h3 className="kl-lead-t">{lead.p.title}</h3>
            <p className="kl-lead-a">{lead.p.answer.t}</p>
            <div className="kl-lead-m"><ProofMeter s={lead.p.strength} /><span className="kl-place">{d.know.tested[lead.p.tested.in]}</span></div>
          </div>
        </Link>
        <ul className="kl-next">
          {cards.slice(1).map((c) => (
            <li key={c.p.id}>
              <Link href={`/app/knowledge/${c.p.id}`}>
                <div><h3 className="kl-next-t">{c.p.title}</h3><ProofMeter s={c.p.strength} /></div>
                <ArrowRight aria-hidden className="kl-go" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
