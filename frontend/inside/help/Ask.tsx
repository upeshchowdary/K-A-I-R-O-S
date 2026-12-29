"use client";
/** Can I just say it? One calm page: the talk in the middle, old chats and what it remembers beside it, on a phone behind two buttons. */
import { Bookmark, ChevronDown, History, Lightbulb, MessageCirclePlus, PencilLine, SquareArrowOutUpRight, Trash2, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, Drawer, Input, Note, PageHead, say } from "@/inside/kit";
import { useAssistantMemory } from "@/lib/assistant/memory";
import { useAssistant } from "@/lib/assistant/store";
import { practiceTitle } from "@/lib/data/knowledge";
import { useI18n } from "@/lib/i18n";
import { useOwnFarm } from "../land/own";
import { fill } from "../words";
import { neat, Talk, useSend } from "./Talk";
import s from "./ask.module.css";

const ICONS = { ask: Lightbulb, write: PencilLine, show: SquareArrowOutUpRight } as const;

/** Before the first question: what can be said here, in a farmer's own words. */
function Start() {
  const { d } = useI18n();
  const t = d.inside.help.ask;
  const { send } = useSend();
  const recent = useAssistant((x) => x.recentQueries), own = useOwnFarm();
  const samples = (g: keyof typeof t.samples) => (own && g === "write" ? [t.samples.write[0]!, t.sampleOwn] : t.samples[g]);
  return (
    <div className={s.start}>
      <h2>{t.tryThese}</h2>
      <div>{(["ask", "write", "show"] as const).map((g) => { const I = ICONS[g]; return <section key={g} aria-label={t.groups[g]}><h3><I size={18} aria-hidden="true" />{t.groups[g]}</h3><ul>{samples(g).map((x) => <li key={x}><button type="button" onClick={() => send(x)}>{x}</button></li>)}</ul></section>; })}</div>
      {recent.length > 0 && <><h2>{t.recent}</h2><ul className={s.recent}>{recent.slice(0, 4).map((x) => <li key={x}><button type="button" onClick={() => send(x)}>{x}</button></li>)}</ul></>}
    </div>
  );
}

function Chats({ done }: { done?: () => void }) {
  const { d } = useI18n();
  const t = d.inside.help.ask;
  const { threads, busy, restoreThread, deleteThread } = useAssistant();
  const drop = (id: string) => { const old = threads; deleteThread(id); say(t.deleted, () => useAssistant.setState({ threads: old })); };
  return threads.length ? <ul className={s.items}>{threads.map((x) => <li key={x.id}><button type="button" disabled={busy} onClick={() => { restoreThread(x.id); done?.(); }}>{x.title}</button><button type="button" aria-label={fill(t.deleteChat, { title: x.title })} onClick={() => drop(x.id)}><Trash2 size={17} aria-hidden="true" /></button></li>)}</ul> : <p className={s.none}>{t.noChats}</p>;
}

function Memory() {
  const { d } = useI18n();
  const t = d.inside.help.ask;
  const { facts, episodes, upsertFact, removeFact, clearMemory } = useAssistantMemory();
  const [draft, setDraft] = useState("");
  const all = () => { const old = { facts, episodes }; clearMemory(); say(t.forgotAll, () => useAssistantMemory.setState(old)); };
  const one = (id: string, text: string) => { const old = facts; removeFact(id); say(fill(t.forgot, { text }), () => useAssistantMemory.setState({ facts: old })); };
  return (
    <>
      <form className={s.remember} onSubmit={(e) => { e.preventDefault(); const x = draft.trim(); if (!x) return; upsertFact({ key: x, category: "farm_fact", text: x, source: "user" }); setDraft(""); say(fill(t.remembered, { text: x })); }}>
        <Input aria-label={t.remember} placeholder={t.rememberHint} maxLength={240} value={draft} onChange={(e) => setDraft(e.target.value)} /><Button type="submit" disabled={!draft.trim()}>{t.keep}</Button>
      </form>
      {facts.length ? <ul className={s.items}>{facts.map((f) => <li key={f.id}><span>{f.text}</span><button type="button" aria-label={fill(t.forgetOne, { text: f.text })} onClick={() => one(f.id, f.text)}><X size={17} aria-hidden="true" /></button></li>)}</ul> : <p className={s.none}>{t.noMemory}</p>}
      {episodes.length > 0 && <details className={s.steps}><summary>{t.lately}<ChevronDown size={15} aria-hidden="true" /></summary><ul>{episodes.slice(0, 5).map((e) => <li key={e.id}>{neat(e.summary)}</li>)}</ul></details>}
      {facts.length + episodes.length > 0 && <Button look="plain" icon={Trash2} onClick={all}>{t.forgetAll}</Button>}
    </>
  );
}

export function AskPage() {
  const { d } = useI18n();
  const t = d.inside.help.ask;
  const { send } = useSend();
  const topic = practiceTitle(useSearchParams().get("topic"));
  const on = useAssistant((x) => x.messages.length > 0), busy = useAssistant((x) => x.busy), clearChat = useAssistant((x) => x.clearChat), setPanel = useAssistant((x) => x.setDrawerOpen);
  const [sheet, setSheet] = useState<"chats" | "memory" | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  useEffect(() => { setPanel(false); }, [setPanel]); // the talk is already here
  return (
    <>
      <div className={s.head} data-on={on || undefined}><PageHead title={on ? t.titleOn : t.title} note={on ? undefined : t.note}>
        <Button className={s.small} icon={History} aria-haspopup="dialog" onClick={() => setSheet("chats")}>{t.chats}</Button>
        <Button className={s.small} icon={Bookmark} aria-haspopup="dialog" onClick={() => setSheet("memory")}>{t.memory}</Button>
        {on && <Button className={s.wide} icon={MessageCirclePlus} disabled={busy} onClick={() => clearChat()}>{t.newChat}</Button>}
      </PageHead></div>
      <div className={s.page}>
        <div>
          {topic && asked !== topic.id && <div className={s.topic}><Note tone="good"><strong>{topic.title}</strong></Note><Button look="main" disabled={busy} onClick={() => { setAsked(topic.id); send(fill(t.topicAsk, { title: topic.title })); }}>{t.topicButton}</Button></div>}
          <Talk empty={<Start />} />
        </div>
        <aside className={s.beside}>
          <section aria-labelledby="chats"><h2 id="chats">{t.chats}</h2><p>{t.chatsNote}</p><Chats /></section>
          <section aria-labelledby="memory"><h2 id="memory">{t.memory}</h2><p>{t.memoryNote}</p><Memory /></section>
        </aside>
      </div>
      {sheet === "chats" && <Drawer low title={t.chats} note={t.chatsNote} close={() => setSheet(null)}><div className={s.inSheet}>{on && <Button look="main" icon={MessageCirclePlus} disabled={busy} onClick={() => { clearChat(); setSheet(null); }}>{t.newChat}</Button>}<Chats done={() => setSheet(null)} /></div></Drawer>}
      {sheet === "memory" && <Drawer low title={t.memory} note={t.memoryNote} close={() => setSheet(null)}><div className={s.inSheet}><Memory /></div></Drawer>}
    </>
  );
}
