"use client";
import Link from "next/link";
import { notFound, useParams } from "next/navigation";
import { Bookmark, BookmarkCheck, ExternalLink, MessageCircle, ShieldAlert, Sprout } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Cite, Lines, Picture, ProofMeter, VerdictTag } from "@/components/knowledge/bits";
import { fmt, useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/format";
import { lt } from "@/lib/demo/types";
import { usePractice, useSavePractice, type PracticeView } from "@/lib/data/knowledge";

export default function PracticePage() {
  const { id } = useParams<{ id: string }>();
  const { data, asOf } = usePractice(id);
  if (!data) notFound();
  return <View v={data} asOf={asOf!} />;
}

function View({ v, asOf }: { v: PracticeView; asOf: string }) {
  const { d, locale } = useI18n();
  const save = useSavePractice();
  const t = d.know;
  const { p, sources, fit } = v;
  const field = v.fields.find((f) => f.stages.some((s) => p.stages.includes(s))) ?? v.fields[0];
  const claim = p.verdict === "weak";
  const when = claim ? null : p.crops.includes("all") && !field ? t.fitGeneral : fit.level === "not-grown" ? null : fit.now && field ? fmt(t.fitNow, { field: lt(field.name, locale) }) : fit.now ? null : t.fitLater;
  return (
    <>
      <PageHeader title={p.title} intro={p.answer.t}
        actions={<>
          <Link className="btn btn-primary" href={`/app/ask?topic=${p.id}`}><MessageCircle aria-hidden />{t.ask}</Link>
          <button type="button" className="btn btn-secondary" aria-pressed={v.saved} onClick={() => save(p.id)}>{v.saved ? <BookmarkCheck aria-hidden /> : <Bookmark aria-hidden />}{v.saved ? t.saved : t.save}</button>
        </>} />
      <div className="wrap kl kl-page">
        <div className="kl-main">
          <section className="kl-sum" aria-labelledby="kl-why">
            <VerdictTag v={p.verdict} />
            <h2 id="kl-why" className="sr-only">{t.why}</h2>
            <ProofMeter s={p.strength} />
            <p>{p.why.t} <Cite ids={p.why.s} sources={sources} /></p>
            <p className="meta">{t.tested[p.tested.in]}. {p.tested.note.t} <Cite ids={p.tested.note.s} sources={sources} /></p>
          </section>

          <Picture c={v} sizes="page" />

          <section className="kl-sec" aria-labelledby="kl-how">
            <h2 id="kl-how" className="kl-h">{claim ? t.howClaim : t.how}</h2>
            <ol className="kl-steps">
              {p.steps.map((s) => <li key={s.when + s.t}><b>{s.when}</b><span>{s.t} <Cite ids={s.s} sources={sources} /></span></li>)}
            </ol>
            {p.amount && (
              <div className="kl-amount">
                <h3>{t.amount}</h3>
                <p>{p.amount.t} <Cite ids={p.amount.s} sources={sources} /></p>
                <p className="meta">{p.amount.place}</p>
              </div>
            )}
            {p.pesticide && (
              <p className="kl-rule"><ShieldAlert aria-hidden /><span><b>{t.pestRule}</b> {t.pestBody}</span></p>
            )}
          </section>

          <section className="kl-sec" aria-labelledby="kl-dont">
            <h2 id="kl-dont" className="kl-h">{claim ? t.dontClaim : t.dont}</h2>
            <Lines items={p.dont} sources={sources} />
          </section>

          <section className="kl-sec" aria-labelledby="kl-found">
            <h2 id="kl-found" className="kl-h">{t.foundTitle}</h2>
            <ul className="kl-finds">
              {p.findings.map((f) => (
                <li key={f.t}>
                  <p>{f.t} <Cite ids={f.s} sources={sources} /></p>
                  <p className="meta">{f.where} · {f.when} · {f.size}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className="kl-sec kl-pair">
            <div><h2 className="kl-h">{t.signs}</h2><Lines items={p.signs} sources={sources} /></div>
            <div><h2 className="kl-h">{t.risks}</h2><Lines items={p.risks} sources={sources} /></div>
          </section>

          <section className="kl-sec" aria-labelledby="kl-unknown">
            <h2 id="kl-unknown" className="kl-h">{t.unknown}</h2>
            <Lines items={p.unknown} sources={sources} />
          </section>

          <section className="kl-sec" aria-labelledby="kl-src">
            <h2 id="kl-src" className="kl-h">{t.sources}</h2>
            <ol className="kl-src">
              {sources.map((s, i) => (
                <li key={s.id} id={`src-${i + 1}`}>
                  <a className="link" href={s.url} target="_blank" rel="noopener noreferrer">{s.title}<ExternalLink aria-hidden /></a>
                  <p className="meta">{s.by}. {s.in}, {s.year}. {t.kinds[s.kind]}. {s.read === "full text" ? t.readFull : t.readAbs}.</p>
                </li>
              ))}
            </ol>
            <p className="meta">{fmt(t.sourcesNote, { date: formatDate(asOf, locale) })}</p>
          </section>
        </div>

        <aside className="kl-side">
          <section className="kl-fit" data-level={fit.level} aria-labelledby="kl-fit">
            <h2 id="kl-fit">{t.fitTitle}</h2>
            <p>{t.fit[fit.level]}</p>
            {when && <p className="meta">{when}</p>}
          </section>
          <section className="kl-cost" aria-labelledby="kl-cost">
            <h2 id="kl-cost">{t.cost}: <b>{t.costs[p.cost]}</b></h2>
            <p className="meta">{p.costNote.t} <Cite ids={p.costNote.s} sources={sources} /></p>
          </section>
          {(v.related.length > 0 || p.grow) && (
            <section aria-labelledby="kl-rel">
              <h2 id="kl-rel">{t.related}</h2>
              <ul className="kl-rel">
                {v.related.map((r) => <li key={r.p.id}><Link className="link" href={`/app/knowledge/${r.p.id}`}>{r.p.title}</Link></li>)}
                {p.grow && <li><Link className="link" href="/app/farm/grow"><Sprout aria-hidden />{t.grow}</Link></li>}
              </ul>
            </section>
          )}
          <p className="meta">{fmt(t.status, { date: formatDate(asOf, locale) })}</p>
        </aside>
      </div>
    </>
  );
}
