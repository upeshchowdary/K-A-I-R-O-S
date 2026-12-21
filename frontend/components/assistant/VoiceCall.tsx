"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { MessageCircle, Mic, MicOff, Phone, PhoneOff, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useAssistant } from "@/lib/assistant/store";
import {
  bindCallHost, bindCallMeter, callState, clearCallNote, endCall, serverCallState, setCallLang, setCallMuted,
  startCall, subscribeCall, voiceAvailable, type CallLang,
} from "@/lib/voice/call";

const useCall = () => useSyncExternalStore(subscribeCall, callState, serverCallState);

function useVoiceAvailable() {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let live = true;
    void voiceAvailable().then(v => { if (live) setOk(v); });
    return () => { live = false; };
  }, []);
  return ok;
}

/**
 * The one way in on every page: type, or call and talk. In the header on wide screens and
 * as a floating pair on phones. During a call the Call button ends it.
 */
export function AskChoice({ place }: { place: "header" | "dock" }) {
  const { d } = useI18n();
  const l = d.voice;
  const pathname = usePathname() ?? "";
  const askOpen = useAssistant(s => s.drawerOpen);
  const setAskOpen = useAssistant(s => s.setDrawerOpen);
  const call = useCall();
  const voice = useVoiceAvailable();
  const onAsk = pathname === "/app/ask";
  const onCall = call.status !== "off";
  const cls = place === "header" ? "kh-ask" : "ask-dock-btn";
  if (place === "dock" && onCall) return null; // on phones the call bar has its own End button

  return (
    <div className={place === "header" ? "ask-choice" : "ask-dock"} role="group" aria-label={d.nav.ask}>
      {onAsk
        ? <span className={cls} data-active aria-current="page"><MessageCircle aria-hidden /><span>{l.text}</span></span>
        : <button type="button" className={cls} title={l.textLabel} aria-expanded={askOpen} onClick={() => setAskOpen(!askOpen)}>
            <MessageCircle aria-hidden /><span>{l.text}</span>
          </button>}
      {voice && (
        <button
          type="button"
          className={`${cls} ask-call`}
          data-on={onCall || undefined}
          title={onCall ? l.end : l.callLabel}
          aria-pressed={onCall}
          onClick={() => (onCall ? endCall() : void startCall())}
        >
          {onCall ? <PhoneOff aria-hidden /> : <Phone aria-hidden />}<span>{onCall ? l.end : l.call}</span>
        </button>
      )}
    </div>
  );
}

/** Live call bar, mounted once in the workspace layout so a call survives page changes. */
export function CallBar() {
  const { d, setLocale } = useI18n();
  const l = d.voice;
  const router = useRouter();
  const call = useCall();

  useEffect(() => { bindCallHost({ router, setLocale }); }, [router, setLocale]);
  useEffect(() => () => { bindCallHost(null); endCall(); }, []);

  if (call.status === "off") {
    if (!call.note) return null;
    return (
      <div className="call-note" role="alert">
        <p>{l[call.note]}</p>
        <button type="button" className="icon-btn" aria-label={l.close} onClick={clearCallNote}><X aria-hidden width={16} /></button>
      </div>
    );
  }

  const label = call.muted ? l.muted : l[call.status];
  const langs: [CallLang, string][] = [["te", "తెలుగు"], ["en", "English"]];
  return (
    <section className="call-bar" data-status={call.status} data-muted={call.muted || undefined} aria-label={l.region}>
      <span className="call-orb" ref={bindCallMeter} aria-hidden><span /></span>
      <div className="call-text">
        <p className="call-status" role="status" aria-live="polite">{label}</p>
        {call.heard && <p className="call-heard" lang={call.lang}><span className="sr-only">{l.you}: </span>“{call.heard}”</p>}
        <p className="call-reply" lang={call.lang} aria-live="polite">
          {call.reply || (call.heard ? "" : l.hint)}
        </p>
      </div>
      <div className="call-controls">
        <fieldset className="seg call-lang">
          <legend className="sr-only">{l.language}</legend>
          {langs.map(([value, name]) => (
            <label key={value} className="seg-opt">
              <input type="radio" name="call-lang" value={value} checked={call.lang === value} onChange={() => setCallLang(value)} />
              <span lang={value}>{name}</span>
            </label>
          ))}
        </fieldset>
        <button type="button" className="call-btn" aria-pressed={call.muted} title={call.muted ? l.unmute : l.mute} onClick={() => setCallMuted(!call.muted)}>
          {call.muted ? <MicOff aria-hidden /> : <Mic aria-hidden />}<span className="sr-only">{call.muted ? l.unmute : l.mute}</span>
        </button>
        <button type="button" className="call-btn call-end" title={l.end} onClick={() => endCall()}>
          <PhoneOff aria-hidden /><span className="sr-only">{l.end}</span>
        </button>
      </div>
    </section>
  );
}
