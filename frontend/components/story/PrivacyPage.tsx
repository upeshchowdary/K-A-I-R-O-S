/** /privacy: what is kept, where, who else gets what, and how to delete it. Plain and still, in the look of About. */
import { ArrowUpRight } from "lucide-react";
import { Foot } from "@/grain/Foot";
import { Header } from "@/grain/Header";
import { formatDate } from "@/lib/format";
import { privacy as p } from "@/lib/i18n/privacy";
import { site } from "@/lib/i18n/site";
import s from "./privacy.module.css";

export function PrivacyPage() {
  return (
    <div className="v2">
      <Header />
      <main id="main">
        <section className="ab-hero"><div className="v2-in">
          <h1 className={`v2-mega ${s.h1}`}>{p.title}</h1>
          <p className="v2-lede v2-lede-ink">{p.lead}</p>
          <p className={s.day}>{p.asOf.replace("{day}", formatDate(p.day))}</p>
        </div></section>
        {p.parts.map((x) => (
          <section key={x.id} id={x.id} className={s.part} aria-labelledby={`p-${x.id}`}><div className={`v2-in ${s.grid}`}>
            <div className={s.side}><h2 id={`p-${x.id}`}>{x.h}</h2>{x.note && <p>{x.note}</p>}</div>
            <div>
              <dl className={s.rows}>{x.rows.map(([h, t]) => <div key={h}><dt>{h}</dt><dd>{t}</dd></div>)}</dl>
              {x.id === "delete" && <>
                <ul className={s.rules}>{p.rules.map(([name, href]) => <li key={href}><a href={href} target="_blank" rel="noopener noreferrer">{name}<ArrowUpRight size={15} aria-hidden="true" /></a></li>)}</ul>
                <p className={s.never}>{p.never}</p>
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the farm pages open with their own styles */}
                <a className="btn btn-primary" href="/app/more/data"><span className="btn-content">{p.open}<ArrowUpRight aria-hidden="true" /></span></a>
              </>}
            </div>
          </div></section>
        ))}
      </main>
      <Foot here="/privacy" credits={site.pub2.credits} />
    </div>
  );
}
