"use client";
/** A line and the exact official words behind it. The words open in a drawer, so the page itself stays short. */
import { ExternalLink, Quote } from "lucide-react";
import { useState } from "react";
import { ButtonLink, Drawer, Note } from "@/inside/kit";
import { lt } from "@/lib/demo/types";
import { formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { SOURCES } from "@/lib/schemes/engine";
import { isOfficial } from "@/lib/schemes/links";
import type { Cite, Line } from "@/lib/schemes/types";
import { fill } from "../words";
import s from "./schemes.module.css";

/** Official dates in the data are a year, a year and a month, or a full day. */
const docDate = (x: string | null) => (!x ? null : x.length === 10 ? formatDate(x) : x.length === 7 ? new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${x}-01`)) : x);

export function Source({ cites, about, reading }: { cites: Cite[]; about: string; reading?: string }) {
  const { d } = useI18n();
  const t = d.inside.help.schemes.src;
  const [open, setOpen] = useState(false);
  if (!cites.length) return null;
  return (
    <>
      <button type="button" className={s.source} aria-haspopup="dialog" onClick={() => setOpen(true)}><Quote size={13} strokeWidth={2.2} aria-hidden="true" />{t.open}<span className="sr">: {about}</span></button>
      {open && (
        <Drawer title={t.title} note={about} close={() => setOpen(false)}>
          <ul className={s.cites}>
            {cites.map((c, i) => {
              const src = SOURCES[c.source]!;
              const href = c.page && !src.url.includes("#") ? `${src.url}#page=${c.page}` : src.url;
              const at = [src.publisher, src.date && fill(t.dated, { date: docDate(src.date)! }), c.page && fill(t.page, { n: c.page }), c.where].filter(Boolean).join(", ");
              return (
                <li key={i}>
                  <blockquote>{c.quote}</blockquote>
                  <p><strong>{src.title}</strong><br />{at}. {fill(t.read, { date: formatDate(src.readOn) })}.{src.copy && ` ${t.copy} ${src.copy}.`}</p>
                  {isOfficial(src.url) && <ButtonLink href={href} target="_blank" rel="noopener noreferrer" icon={ExternalLink}>{t.link}</ButtonLink>}
                </li>
              );
            })}
          </ul>
          {reading && <Note tone="info"><strong>{d.inside.help.schemes.reading}</strong> {reading}</Note>}
        </Drawer>
      )}
    </>
  );
}

/** One sentence with its source. A sentence with no source is our own advice, and says so. */
export function Told({ line, tag }: { line: Line; tag?: string }) {
  const { d, locale } = useI18n();
  const t = d.inside.help.schemes;
  const text = lt(line.text, locale);
  return (
    <div className={s.told}>
      <p>{tag && <strong>{tag}</strong>}{text}</p>
      {line.ended && <p className={s.ended}>{fill(t.ended, { date: formatDate(line.ended) })}</p>}
      {line.cites.length ? <Source cites={line.cites} about={text} /> : <small>{t.advice}</small>}
    </div>
  );
}
