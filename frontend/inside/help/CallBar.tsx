"use client";
/** A voice call that goes with you from page to page. The bar stands under the header; the call itself lives outside React (lib/voice/call). */
import { Mic, MicOff, Phone, PhoneOff, X } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Button } from "@/inside/kit";
import { useAssistant } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";
import { bindCallHost, bindCallMeter, callState, clearCallNote, endCall, serverCallState, setCallLang, setCallMuted, startCall, subscribeCall, voiceAvailable, type CallLang } from "@/lib/voice/call";
import { slipsOf, stateOf } from "./slips";
import s from "./call.module.css";

/** Only on a call that asks for a yes. */
const Slips = dynamic(() => import("./Slip").then((m) => m.Slips), { ssr: false });

export const useCall = () => useSyncExternalStore(subscribeCall, callState, serverCallState);
/** Whether calls work here at all. Asked once; until the answer is yes there is no button that does nothing. */
export function useVoice() {
  const [ok, setOk] = useState(false);
  useEffect(() => { let live = true; void voiceAvailable().then((v) => { if (live) setOk(v); }); return () => { live = false; }; }, []);
  return ok;
}

/** Starts a call, and ends it while one is on. Shows nothing where calls do not work. */
export function CallButton({ round, named }: { round?: boolean; named?: boolean }) {
  const { d } = useI18n();
  const t = d.inside.help.call;
  const call = useCall(), voice = useVoice(), on = call.status !== "off";
  if (!voice) return null;
  const press = () => (on ? endCall() : void startCall());
  if (round) return <button type="button" className={s.round} data-on={on || undefined} data-named={named || undefined} data-tour={named ? "call" : undefined} aria-label={on ? t.end : t.callLabel} title={on ? t.end : t.callLabel} onClick={press}>{on ? <PhoneOff size={20} aria-hidden="true" /> : <Phone size={20} aria-hidden="true" />}{named && <span>{on ? t.end : t.call}</span>}</button>;
  return <Button icon={on ? PhoneOff : Phone} look={on ? "danger" : "soft"} title={on ? t.end : t.callLabel} onClick={press}>{on ? t.end : t.call}</Button>;
}

const LANGS: [CallLang, string][] = [["te", "తెలుగు"], ["en", "English"]];

/** Mount once, in the frame that stays while pages change. Where no page takes the call on, it ends by itself. */
export function CallBar() {
  const { d, setLocale } = useI18n();
  const t = d.inside.help.call;
  const router = useRouter();
  const route = usePathname() ?? "/app/today";
  const call = useCall();
  const voice = useVoice();
  const waiting = useAssistant((x) => x.messages.findLast((m) => slipsOf(m).some((p) => stateOf(m, p.id) === "pending")));
  useEffect(() => { bindCallHost({ router, setLocale }); }, [router, setLocale]);
  useEffect(() => () => bindCallHost(null), []);
  // what was said on the call stays in view afterwards, so the next question can be typed
  const said = useRef(false);
  useEffect(() => {
    if (call.heard) said.current = true;
    if (call.status !== "off" || !said.current) return;
    said.current = false;
    const a = useAssistant.getState();
    if (route !== "/app/ask" && a.messages.length) a.setDrawerOpen(true);
  }, [call.status, call.heard, route]);
  if (call.status === "off") {
    if (!call.note) return null;
    return <div className={s.note} role="alert"><p>{t[call.note]}</p>{voice && call.note !== "unavailable" && <Button look="main" icon={Phone} onClick={() => void startCall()}>{t.again}</Button>}<button type="button" aria-label={t.close} onClick={clearCallNote}><X size={18} aria-hidden="true" /></button></div>;
  }
  return (
    <section className={s.bar} data-status={call.status} data-muted={call.muted || undefined} aria-label={t.region}>
      <span className={s.ears} ref={bindCallMeter} aria-hidden="true">{Array.from({ length: 22 }, (_, i) => <i key={i} style={{ "--i": i, "--h": 0.35 + 0.65 * Math.abs(Math.sin(i * 1.7)) } as CSSProperties} />)}</span>
      <div className={s.text}>
        <p className={s.state} role="status">{call.muted ? t.muted : t.status[call.status]}</p>
        {call.heard && <p className={s.heard} lang={call.lang}><span>{t.you}</span> {call.heard}</p>}
        <p className={s.reply} lang={call.reply ? call.lang : undefined} aria-live="polite">{call.reply || (call.heard ? "" : t.hint)}</p>
      </div>
      {waiting && <div className={s.asks}><p>{t.safety}</p><Slips m={waiting} route={route} open /></div>}
      <div className={s.tools}>
        <fieldset><legend className="sr">{t.language}</legend>{LANGS.map(([v, name]) => <label key={v} data-on={call.lang === v || undefined}><input type="radio" name="call-lang" value={v} checked={call.lang === v} onChange={() => setCallLang(v)} /><span lang={v}>{name}</span></label>)}</fieldset>
        <button type="button" aria-pressed={call.muted} onClick={() => setCallMuted(!call.muted)}>{call.muted ? <MicOff size={19} aria-hidden="true" /> : <Mic size={19} aria-hidden="true" />}{call.muted ? t.unmute : t.mute}</button>
        <button type="button" data-end="" onClick={() => endCall()}><PhoneOff size={19} aria-hidden="true" />{t.end}</button>
      </div>
    </section>
  );
}
