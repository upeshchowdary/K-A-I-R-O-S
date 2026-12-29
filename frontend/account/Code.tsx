"use client";
/**
 * Six digits from the email. One real field lies over six drawn boxes, so a phone can fill it in by itself, a pasted code just works and a screen reader
 * meets one field. Every digit lifts the sun a little; a wrong code brings a cloud and the digits fall out; the right one closes the boxes into a tick.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { account as t } from "@/lib/i18n/account";
import { useRoom, useSun } from "./Room";
import { Tick, Wrong } from "./parts";
import s from "./account.module.css";

const AGAIN = 30, wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Is = "open" | "check" | "wrong" | "right";

export function Code({ email, check, right, again, change }: { email: string; /** Resolves to what was wrong, or null. */ check: (code: string) => Promise<string | null>; /** After the tick. */ right: () => void; again: () => Promise<string | null>; change: () => void }) {
  const { cloud, ways } = useRoom(), [code, setCode] = useState(""), [shown, setShown] = useState(""), [from, setFrom] = useState(0), [is, setIs] = useState<Is>("open"), [wrong, setWrong] = useState(""), [note, setNote] = useState(""), [left, setLeft] = useState(AGAIN), [round, setRound] = useState(0);
  const field = useRef<HTMLInputElement>(null), fall = useRef<ReturnType<typeof setTimeout>>(undefined), live = useRef(true);
  useSun(is === "right" ? 0.8 : 0.16 + code.length * 0.065, 0.9);
  useEffect(() => { live.current = true; field.current?.focus(); return () => { live.current = false; clearTimeout(fall.current); }; }, []);
  useEffect(() => { if (left <= 0) return; const k = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(k); }, [left]);

  const send = async (c: string) => {
    if (is === "check" || is === "right") return; if (c.length < 6) { setWrong(t.wrong.code); field.current?.focus(); return; }
    setIs("check"); setNote(""); const [w] = await Promise.all([check(c), wait(550)]); if (!live.current) return; // an answer in a blink would look like no check at all
    if (w === null) { setIs("right"); await wait(1150); if (live.current) right(); return; }
    // the field is empty at once, so typing can go on; the drawn digits stay a moment and then fall
    setIs("wrong"); setWrong(w); cloud(); setCode(""); field.current?.focus(); fall.current = setTimeout(() => { setIs("open"); setShown(""); }, 1050);
  };
  const type = (v: string) => {
    const c = v.replace(/\D/g, "").slice(0, 6); clearTimeout(fall.current); setFrom(is === "wrong" ? 0 : Math.min(shown.length, c.length)); setIs("open"); setCode(c); setShown(c); setWrong(""); if (c.length === 6 && c !== code) void send(c);
  };
  const more = async () => { setLeft(AGAIN); setRound(round + 1); setWrong(""); setCode(""); setShown(""); setIs("open"); const w = await again(); if (w) { setWrong(w); setLeft(5); } else setNote(t.code.resent); field.current?.focus(); };
  const at = Math.min(5, code.length);
  return (
    <form className={s.form} noValidate onSubmit={(e) => { e.preventDefault(); void send(code); }}>
      <h1>{t.code.h}</h1><p className={s.note}>{ways.mail === "window" ? t.code.window : <>{t.code.sent.split("{x}")[0]}<strong>{email}</strong>{t.code.sent.split("{x}")[1]}</>}</p>
      <div className={s.code} data-is={is} style={{ "--at": at, "--over": at > 2 ? 1 : 0 } as CSSProperties} translate="no" dir="ltr">
        <input ref={field} aria-label={t.code.label} aria-invalid={!!wrong || undefined} aria-describedby="code-wrong" name="code" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code" value={code} readOnly={is === "check" || is === "right"} onChange={(e) => type(e.target.value)} onSelect={(e) => { const n = e.currentTarget.value.length; if (e.currentTarget.selectionEnd !== n && e.currentTarget.selectionStart === e.currentTarget.selectionEnd) e.currentTarget.setSelectionRange(n, n); }} />
        <div className={s.slots} aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => <b key={i} data-full={shown[i] ? "" : undefined} style={{ "--i": i, "--late": `${Math.max(0, i - from) * 30}ms` } as CSSProperties}>{shown[i] && <span key={shown[i]}>{shown[i]}</span>}</b>)}
          <i className={s.ring} data-empty={!code[at] || undefined} />
          {is === "right" && <em className={s.seal}><Tick /></em>}
        </div>
      </div>
      <div className={s.state}><div id="code-wrong"><Wrong>{wrong}</Wrong></div><p role="status">{is === "right" ? t.code.right : is === "check" ? t.code.busy : note}</p></div>
      <div className={s.again}>
        {left > 0 ? <span className={s.clock}><svg key={round} viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" /><circle cx="10" cy="10" r="8" pathLength={1} style={{ animationDuration: `${AGAIN}s` }} /></svg>{t.code.wait.replace("{n}", String(left))}</span> : <button type="button" className={s.link} onClick={more}>{t.code.again}</button>}
        <button type="button" className={s.link} onClick={change}>{t.code.otherGo}</button>
      </div>
    </form>
  );
}
