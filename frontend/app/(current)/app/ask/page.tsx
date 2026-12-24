"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Bookmark, History, Plus, Trash2, X } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { AssistantPanel } from "@/components/assistant/AssistantPanel";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { practiceTitle } from "@/lib/data/knowledge";
import { lt } from "@/lib/demo/types";
import { useDemo, useHydrated } from "@/lib/store";
import { runAssistantTurn } from "@/lib/assistant/executor";
import { useAssistantMemory } from "@/lib/assistant/memory";
import { useAssistant } from "@/lib/assistant/store";
import { Notice } from "@/components/ui/primitives";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";

function AskContent() {
  const { FARMS, SEASONS } = useCatalog();
  const { d, locale, setLocale } = useI18n();
  const params = useSearchParams();
  const router = useRouter();
  const hydrated = useHydrated();

  const farmId = useDemo((s) => s.farmId);
  const seasonId = useDemo((s) => s.seasonId);
  const farm = FARMS.find((f) => f.id === farmId) ?? FARMS[0]!;
  const season = SEASONS.find((s) => s.id === seasonId);

  const recentQueries = useAssistant((s) => s.recentQueries);
  const threads = useAssistant((s) => s.threads);
  const ctx = useAssistant((s) => s.context);
  const busy = useAssistant((s) => s.busy);
  const clearChat = useAssistant((s) => s.clearChat);
  const restoreThread = useAssistant((s) => s.restoreThread);
  const deleteThread = useAssistant((s) => s.deleteThread);

  const facts = useAssistantMemory((s) => s.facts);
  const episodes = useAssistantMemory((s) => s.episodes);
  const upsertFact = useAssistantMemory((s) => s.upsertFact);
  const removeFact = useAssistantMemory((s) => s.removeFact);
  const clearMemory = useAssistantMemory((s) => s.clearMemory);

  const [memDraft, setMemDraft] = useState("");

  const topicId = params.get("topic");
  const topic = practiceTitle(topicId);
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

  const handleAddMemory = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = memDraft.trim();
    if (!clean) return;
    upsertFact({
      key: clean.slice(0, 32),
      category: "farm_fact",
      text: clean,
      source: "user",
    });
    setMemDraft("");
  };

  return (
    <div className="wrap ask-grid">
      <Reveal>
        <section className="ask-main surface" aria-label={d.routes.ask.title}>
          {topic && (
            <div style={{ padding: "12px 16px 0" }}>
              <Notice tone="info" title={topic.title}>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => replayQuery(`Does this work on my farm, and how strong is the proof: ${topic.title}`)}
                >
                  {d.know.ask}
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
              <TactileButton variant="quiet" size="sm" disabled={busy} onClick={() => clearChat()}>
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
              {ctx.lastFieldId && (
                <>
                  <dt>Field</dt>
                  <dd>{ctx.lastFieldId}</dd>
                </>
              )}
              {ctx.lastWeatherPoint && (
                <>
                  <dt>Weather</dt>
                  <dd>{ctx.lastWeatherPoint.label}</dd>
                </>
              )}
            </dl>
          </section>
        </Reveal>

        <Reveal delay={0.07}>
          <section className="surface surface-pad stack" style={{ gap: 10 }} aria-label="Long-term memory">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <p className="label" style={{ margin: 0, display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Bookmark aria-hidden width={14} />Farm memory
              </p>
              {hydrated && (facts.length > 0 || episodes.length > 0) && (
                <button type="button" className="link-btn meta" onClick={clearMemory}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Trash2 aria-hidden width={12} />Clear
                  </span>
                </button>
              )}
            </div>

            <form onSubmit={handleAddMemory} style={{ display: "flex", gap: 6 }}>
              <label className="sr-only" htmlFor="ask-memory-input">Add farm memory</label>
              <input
                id="ask-memory-input"
                className="input"
                style={{ minHeight: 34, fontSize: 13 }}
                value={memDraft}
                maxLength={240}
                placeholder="Remember a preference or fact…"
                onChange={(e) => setMemDraft(e.target.value)}
              />
              <TactileButton type="submit" variant="secondary" size="sm" disabled={!memDraft.trim()}>
                Save
              </TactileButton>
            </form>

            {hydrated && facts.length > 0 ? (
              <ul className="ask-mem-list">
                {facts.slice(0, 8).map((f) => (
                  <li key={f.id} className="ask-mem-item">
                    <span className="ask-mem-text">
                      <span className="meta" style={{ textTransform: "uppercase", fontSize: 10, letterSpacing: "0.04em" }}>
                        {f.category.replace("_", " ")}
                      </span>{" "}
                      {f.text}
                    </span>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 24, height: 24 }}
                      aria-label={`Forget ${f.key}`}
                      onClick={() => removeFact(f.id)}
                    >
                      <X aria-hidden width={12} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="meta" style={{ margin: 0 }}>
                Saved preferences, buyers, and farm facts persist across chats.
              </p>
            )}

            {hydrated && episodes.length > 0 && (
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8 }}>
                <p className="meta" style={{ margin: "0 0 6px", fontWeight: 600 }}>Recent completed tasks</p>
                <ul className="bullets" style={{ margin: 0 }}>
                  {episodes.slice(0, 3).map((ep) => (
                    <li key={ep.id} className="meta">{ep.summary}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </Reveal>

        {threads.length > 0 && (
          <Reveal delay={0.09}>
            <section className="surface surface-pad stack" style={{ gap: 8 }}>
              <p className="label" style={{ margin: 0, display: "inline-flex", alignItems: "center", gap: 6 }}>
                <History aria-hidden width={14} />Saved threads
              </p>
              <ul className="ask-mem-list">
                {threads.map((t) => (
                  <li key={t.id} className="ask-mem-item">
                    <button
                      type="button"
                      className="link-btn"
                      style={{ textAlign: "left", flex: 1 }}
                      disabled={busy}
                      onClick={() => restoreThread(t.id)}
                    >
                      {t.title}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 24, height: 24 }}
                      aria-label={`Delete thread ${t.title}`}
                      onClick={() => deleteThread(t.id)}
                    >
                      <X aria-hidden width={12} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </Reveal>
        )}

        <Reveal delay={0.1}>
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
