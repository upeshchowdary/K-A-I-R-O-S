"use client";
import Link from "next/link";
import { notFound, useParams } from "next/navigation";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { useDemo } from "@/lib/store";
import { lt } from "@/lib/demo/types";
import { formatDate } from "@/lib/format";
import { Notice, SectionHead, Evidence } from "@/components/ui/primitives";
import { TierMeter } from "@/components/features/knowledge";

export default function GuidanceDetail() {
  const { GUIDANCE } = useCatalog();
  const { id } = useParams<{ id: string }>();
  const g = GUIDANCE.find((x) => x.id === id);
  if (!g) notFound();
  return <View id={g.id} />;
}

function View({ id }: { id: string }) {
  const { GUIDANCE } = useCatalog();
  const { d, locale } = useI18n();
  const st = useDemo();
  const g = GUIDANCE.find((x) => x.id === id)!;
  const saved = st.bookmarks.includes(g.id);
  return (
    <>
      <PageHeader title={lt(g.title, locale)} intro={lt(g.summary, locale)}
        actions={<>
          <Link className="btn btn-primary" href={`/app/ask?topic=${g.id}`}>{d.know.askAbout}</Link>
          <button type="button" className="btn btn-secondary" aria-pressed={saved} onClick={() => st.set("bookmarks", saved ? st.bookmarks.filter((x) => x !== g.id) : [...st.bookmarks, g.id])}>{saved ? <BookmarkCheck aria-hidden /> : <Bookmark aria-hidden />}{saved ? d.know.bookmarked : d.know.bookmark}</button>
        </>} />
      <div className="wrap stack">
        {g.appliesToFarm === "insufficient" && <Notice tone="none" title={d.know.insufficient} />}
        <div className="grid-main">
          <section className="surface surface-pad stack">
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}><TierMeter tier={g.tier} /><span className="meta">{d.know.tierHelp[g.tier]}</span></div>
            <dl className="kv">
              {g.effect && <><dt>{d.know.effect}</dt><dd>{lt(g.effect, locale)}</dd></>}
              <dt>{d.know.method}</dt><dd>{lt(g.method, locale)}</dd>
              <dt>{d.know.cohort}</dt><dd>{g.cohortN !== null && g.cohortN >= 5 ? g.cohortN : d.know.suppressed}</dd>
              <dt>{d.know.stage}</dt><dd>{lt(g.stage, locale)}</dd>
              <dt>{d.know.region}</dt><dd>{lt(g.region, locale)}</dd>
              <dt>{d.know.reviewed}</dt><dd>{formatDate(g.reviewed, locale)}</dd>
            </dl>
            <Evidence source={g.source} label={d.know.viewSource} />
          </section>
          <aside className="stack">
            <section className="surface surface-pad"><SectionHead title={d.know.limitations} /><ul className="bullets">{g.limitations.map((x, i) => <li key={i}>{lt(x, locale)}</li>)}</ul>
              {g.contraindications.length > 0 && <><h3 className="label">{d.know.avoid}</h3><ul className="bullets">{g.contraindications.map((x, i) => <li key={i}>{lt(x, locale)}</li>)}</ul></>}</section>
            {g.related.length > 0 && <section className="surface surface-pad"><SectionHead title={d.know.related} /><ul className="bullets">{g.related.map((r) => { const x = GUIDANCE.find((y) => y.id === r); return x ? <li key={r}><Link className="link" href={`/app/knowledge/${r}`}>{lt(x.title, locale)}</Link></li> : null; })}</ul></section>}
          </aside>
        </div>
        <p className="meta">{d.know.synthetic}</p>
      </div>
    </>
  );
}
