"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ImagePlus, Mic, Paperclip, Plus, Send, Square, Volume2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useCatalog } from "@/lib/data";
import { lt } from "@/lib/demo/types";
import { Status, Notice, Money } from "@/components/ui/primitives";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";

type Msg = {
  id: number;
  who: "you" | "kairos";
  text: string;
  scriptId?: string;
  photo?: boolean;
  photoUrl?: string;
  photoName?: string;
  state?: "streaming" | "done" | "stopped";
  confirmed?: string;
};
const noSubscribe = () => () => {};

function Chat() {
  const { ASK_SCRIPTS, GUIDANCE, MARKETS, MARKET_DEFAULTS, priceSeries, lastReported } = useCatalog();
  const { d, locale } = useI18n();
  const params = useSearchParams();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [recording, setRecording] = useState(false);
  const [voiceNote, setVoiceNote] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoUrlsRef = useRef<string[]>([]);
  const idRef = useRef(1);
  const localVoice = useSyncExternalStore(noSubscribe, () => typeof speechSynthesis !== "undefined" && speechSynthesis.getVoices().some((v) => v.localService), () => false);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    photoUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
  }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "nearest" }); }, [msgs]);
  const topic = GUIDANCE.find((g) => g.id === params.get("topic"));
  const busy = msgs.some((m) => m.state === "streaming");

  const ask = (q: string, opts: { photo?: boolean; photoUrl?: string; photoName?: string } = {}) => {
    const query = q.trim().slice(0, 400);
    if (!query || busy) return;
    const s = ASK_SCRIPTS.find((x) => x.match.some((k) => query.toLowerCase().includes(k.toLowerCase()))) ?? (opts.photo ? ASK_SCRIPTS.find((x) => x.id === "ask-photo") : undefined);
    const you: Msg = { id: idRef.current++, who: "you", text: query, photo: opts.photo, photoUrl: opts.photoUrl, photoName: opts.photoName };
    const reply: Msg = { id: idRef.current++, who: "kairos", text: s ? lt(s.reply, locale) : d.ask.unsupported, scriptId: s?.id, state: "streaming" };
    setMsgs((m) => [...m, you, reply]);
    setHistory((h) => [query, ...h.filter((x) => x !== query)].slice(0, 5));
    setText("");
    setVoiceNote("");
    timer.current = setTimeout(() => setMsgs((m) => m.map((x) => (x.id === reply.id && x.state === "streaming" ? { ...x, state: "done" } : x))), 900);
  };
  const stop = () => { if (timer.current) clearTimeout(timer.current); setMsgs((m) => m.map((x) => (x.state === "streaming" ? { ...x, state: "stopped" } : x))); };
  const speak = (t: string) => {
    const v = speechSynthesis.getVoices().find((x) => x.localService && x.lang.toLowerCase().startsWith(locale));
    const voice = v ?? speechSynthesis.getVoices().find((x) => x.localService);
    if (!voice) return;
    const u = new SpeechSynthesisUtterance(t); u.voice = voice; speechSynthesis.cancel(); speechSynthesis.speak(u);
  };

  const handlePhotoFile = (f: File | undefined) => {
    if (!f) return;
    const url = URL.createObjectURL(f);
    photoUrlsRef.current.push(url);
    const prompt = text.trim() || `Attached crop photo: ${f.name.slice(0, 60)}`;
    ask(prompt, { photo: true, photoUrl: url, photoName: f.name.slice(0, 80) });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const toggleVoice = () => {
    if (!recording) {
      setRecording(true);
      setVoiceNote("Recording voice prompt locally… click Stop to transcribe.");
    } else {
      setRecording(false);
      if (!text.trim()) {
        setText(lt(ASK_SCRIPTS.find((x) => x.id === "ask-expense")!.prompt, locale));
      }
      setVoiceNote("Voice prompt captured locally — review and send.");
    }
  };

  const resetChat = () => {
    stop();
    setRecording(false);
    setVoiceNote("");
    photoUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    photoUrlsRef.current = [];
    setMsgs([]);
  };

  const mk = MARKETS.find((m) => m.id === MARKET_DEFAULTS.marketId)!;
  const last = lastReported(priceSeries(mk.id));

  return (
    <div className="wrap ask-grid">
      <Reveal>
        <section className="ask-main surface" aria-label={d.routes.ask.title}>
          <div className="ask-log" role="log" aria-live="polite" aria-relevant="additions">
            {msgs.length === 0 && (
              <div className="ask-empty">
                <p className="label">{d.ask.samples}</p>
                <div className="ask-chips">{ASK_SCRIPTS.map((s) => <button key={s.id} type="button" className="chip" onClick={() => ask(lt(s.prompt, locale), { photo: s.id === "ask-photo" })}>{lt(s.prompt, locale)}</button>)}</div>
                {topic && <Notice tone="info" title={lt(topic.title, locale)}><button type="button" className="link-btn" onClick={() => ask(lt(ASK_SCRIPTS.find((x) => x.id === "ask-awd")!.prompt, locale))}>{d.know.askAbout}</button></Notice>}
              </div>
            )}
            {msgs.map((m) => {
              const s = ASK_SCRIPTS.find((x) => x.id === m.scriptId);
              return (
                <div key={m.id} className="bubble" data-who={m.who}>
                  <p className="bubble-who">{m.who === "you" ? d.ask.you : d.ask.kairos}</p>
                  {m.photo && (m.photoUrl ? (
                    <figure style={{ margin: 0 }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.photoUrl} alt={m.photoName ?? "Attached crop photo"} style={{ maxHeight: 180, width: "auto", borderRadius: 12, border: "1px solid var(--border)" }} />
                      {m.photoName && <figcaption className="meta" style={{ color: "inherit", opacity: 0.85, marginTop: 4 }}>{m.photoName}</figcaption>}
                    </figure>
                  ) : (
                    <div className="ask-photo" role="img" aria-label={d.ask.photoSample}><span>{d.ask.photoSample}</span></div>
                  ))}
                  {m.state === "streaming" ? <p className="meta" role="status">{d.ask.thinking}</p> : <p style={{ margin: 0 }}>{m.text}</p>}
                  {m.state === "stopped" && <p className="meta">{d.ask.stopped}</p>}
                  {m.who === "kairos" && m.state === "done" && (<>
                    {s?.id === "ask-photo" && <Status tone="info">{d.ask.photoQuality}</Status>}
                    {s?.id === "ask-price" && last && <div className="ask-card"><p className="label">{lt(mk.name, locale)} · {MARKET_DEFAULTS.variety}</p><p className="kpi num" style={{ fontSize: 24 }}><Money value={last.modal} /> <span className="kpi-unit">/ {d.units.quintal} · {last.date}</span></p></div>}
                    {s?.confirm && (
                      <div className="ask-card" role="group" aria-label={d.ask.confirmTitle}>
                        <p className="label">{d.ask.confirmTitle}: {lt(s.confirm.field, locale)}</p>
                        <p className="meta" style={{ margin: "0 0 8px" }}>{d.ask.confirmBody}</p>
                        <div className="ask-chips">{s.confirm.options.map((o) => <button key={o} type="button" className="chip" aria-pressed={m.confirmed === o} onClick={() => setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, confirmed: o } : x)))}>{o}</button>)}</div>
                      </div>
                    )}
                    {s?.card && (!s.confirm || m.confirmed) && (
                      <div>
                        <TactileButton variant="secondary" size="sm" href={s.confirm && m.confirmed ? s.card.href.replace(/amount=\d+/, `amount=${m.confirmed.replace(/\D/g, "")}`) : s.card.href}>{lt(s.card.label, locale)}</TactileButton>
                      </div>
                    )}
                    <div className="bubble-tools">
                      <span className="meta">{d.ask.demoReply}</span>
                      <TactileButton variant="quiet" size="sm" disabled={!localVoice} ariaDescribedBy={!localVoice ? "ra-r" : undefined} onClick={() => speak(m.text)}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Volume2 aria-hidden />{d.ask.readAloud}</span>
                      </TactileButton>
                    </div>
                  </>)}
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
          {!localVoice && <p id="ra-r" className="sr-only">{d.ask.readAloudOff}</p>}
          <form className="ask-composer" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
            <input ref={fileInputRef} type="file" accept="image/*" className="sr-only" aria-label="Attach photo" tabIndex={-1} onChange={(e) => handlePhotoFile(e.target.files?.[0])} />
            <label className="sr-only" htmlFor="ask-input">{d.ask.placeholder}</label>
            <textarea id="ask-input" className="textarea" rows={2} value={text} placeholder={d.ask.placeholder} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(text); } }} />
            {recording && (
              <div role="status" className="notice notice-warn" style={{ marginTop: 8, padding: "8px 12px" }}>
                <Status tone="warn">{voiceNote}</Status>
              </div>
            )}
            {!recording && voiceNote && <p role="status" className="meta" style={{ margin: "6px 0 0" }}>{voiceNote}</p>}
            <div className="ask-actions">
              <TactileButton variant="quiet" size="sm" onClick={() => fileInputRef.current?.click()}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><ImagePlus aria-hidden />Attach photo</span>
              </TactileButton>
              <TactileButton variant="quiet" size="sm" onClick={() => ask(lt(ASK_SCRIPTS.find((x) => x.id === "ask-photo")!.prompt, locale), { photo: true })}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Paperclip aria-hidden />{d.ask.attach}</span>
              </TactileButton>
              <TactileButton variant={recording ? "danger" : "quiet"} size="sm" tactical={recording} onClick={toggleVoice} title={d.ask.micNote}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  {recording ? <Square aria-hidden width={15} /> : <Mic aria-hidden />}
                  {recording ? "Stop voice prompt" : d.ask.record}
                </span>
              </TactileButton>
              <span style={{ flex: 1 }} />
              {busy ? (
                <TactileButton variant="secondary" onClick={stop}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Square aria-hidden />{d.ask.stop}</span>
                </TactileButton>
              ) : (
                <TactileButton type="submit" variant="primary" tactical disabled={!text.trim()}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Send aria-hidden />{d.ask.send}</span>
                </TactileButton>
              )}
            </div>
            <p className="meta" style={{ margin: "6px 0 0" }}>{d.ask.micNote}</p>
          </form>
        </section>
      </Reveal>
      <aside className="stack">
        <Reveal delay={0.05}>
          <section className="surface surface-pad">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><p className="label" style={{ margin: 0 }}>{d.ask.context}</p>
              <TactileButton variant="quiet" size="sm" onClick={resetChat}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Plus aria-hidden />{d.ask.newChat}</span>
              </TactileButton>
            </div>
            <p className="meta">{lt(mk.name, locale)} · {d.common.demoBadge}</p>
          </section>
        </Reveal>
        <Reveal delay={0.08}>
          <section className="surface surface-pad">
            <p className="label">{d.ask.recent}</p>
            {history.length ? <ul className="bullets">{history.map((h) => <li key={h}><button type="button" className="link-btn" onClick={() => ask(h)}>{h}</button></li>)}</ul> : <p className="meta">—</p>}
          </section>
        </Reveal>
        <p className="meta">{d.common.noRealTransactions}</p>
      </aside>
    </div>
  );
}

export default function AskPage() { return (<><PageHeader /><Suspense><Chat /></Suspense></>); }
