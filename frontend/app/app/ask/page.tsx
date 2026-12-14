"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { AssistantPanel } from "@/components/assistant/AssistantPanel";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { lt } from "@/lib/demo/types";
import { useDemo } from "@/lib/store";
import { runAssistantTurn } from "@/lib/assistant/executor";
import { useAssistant } from "@/lib/assistant/store";
import { Notice } from "@/components/ui/primitives";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";

function AskContent() {
  const { FARMS, SEASONS, GUIDANCE } = useCatalog();
  const { d, locale, setLocale } = useI18n();
  const params = useSearchParams();
  const router = useRouter();

  const farmId = useDemo((s) => s.farmId);
  const seasonId = useDemo((s) => s.seasonId);
  const farm = FARMS.find((f) => f.id === farmId) ?? FARMS[0]!;
  const season = SEASONS.find((s) => s.id === seasonId);

  const recentQueries = useAssistant((s) => s.recentQueries);
  const ctx = useAssistant((s) => s.context);
  const busy = useAssistant((s) => s.busy);
  const clearChat = useAssistant((s) => s.clearChat);

  const topicId = params.get("topic");
  const topic = GUIDANCE.find((g) => g.id === topicId);
  const askedTopicRef = useRef<string | null>(null);

  useEffect(() => {
    if (!topic || askedTopicRef.current === topic.id || busy) return;
    askedTopicRef.current = topic.id;
  }, [topic, busy]);

  const replayQuery = (q: string) => {
    if (busy) return;
    void runAssistantTurn({
      message: q,
      currentRoute: "/app/ask",
      locale,
      router,
      setLocale,
    });
  };

  return (
    <div className="wrap ask-grid">
      <Reveal>
        <section className="ask-main surface" aria-label={d.routes.ask.title}>
          {topic && (
            <div style={{ padding: "12px 16px 0" }}>
              <Notice tone="info" title={lt(topic.title, locale)}>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => replayQuery(`Tell me about ${lt(topic.title, "en")} and whether it applies to my farm`)}
                >
                  {d.know.askAbout}
                </button>
              </Notice>
            </div>
          )}
          <AssistantPanel />
        </section>
      </Reveal>
      <aside className="stack">
        <Reveal delay={0.05}>
          <section className="surface surface-pad stack" style={{ gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <p className="label" style={{ margin: 0 }}>{d.ask.context}</p>
              <TactileButton variant="quiet" size="sm" disabled={busy} onClick={clearChat}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <Plus aria-hidden width={15} />{d.ask.newChat}
                </span>
              </TactileButton>
            </div>
            <dl className="mini-dl" style={{ margin: 0 }}>
              <dt>{d.settings.farm}</dt>
              <dd>{lt(farm.name, locale)}</dd>
              {season && (
                <>
                  <dt>{d.settings.season}</dt>
                  <dd>{lt(season.name, locale)}</dd>
                </>
              )}
              {ctx.lastCrop && (
                <>
                  <dt>{d.markets.crop}</dt>
                  <dd>{ctx.lastCrop}{ctx.lastVariety ? ` · ${ctx.lastVariety}` : ""}</dd>
                </>
              )}
              {ctx.lastDistrict && (
                <>
                  <dt>{d.markets.district}</dt>
                  <dd>{ctx.lastDistrict}</dd>
                </>
              )}
            </dl>
          </section>
        </Reveal>
        <Reveal delay={0.08}>
          <section className="surface surface-pad">
            <p className="label">{d.ask.recent}</p>
            {recentQueries.length ? (
              <ul className="bullets">
                {recentQueries.map((h) => (
                  <li key={h}>
                    <button type="button" className="link-btn" onClick={() => replayQuery(h)}>
                      {h}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="meta">—</p>
            )}
          </section>
        </Reveal>
        <p className="meta">{d.common.noRealTransactions}</p>
      </aside>
    </div>
  );
}

export default function AskPage() {
  return (
    <>
      <PageHeader />
      <Suspense>
        <AskContent />
      </Suspense>
    </>
  );
}
