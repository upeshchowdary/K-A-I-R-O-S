"use client";
/** Six digits from the email. One real field, so a phone can fill it in by itself and a pasted code just works; the digits also appear on the sheet, in grain. */
import { useEffect, useRef, useState } from "react";
import { account as t } from "@/lib/i18n/account";
import { useRoom } from "./Room";
import { Wrong } from "./parts";
import s from "./account.module.css";

export function Code({ email, check, again, change }: { email: string; /** Resolves to what was wrong, or null. */ check: (code: string) => Promise<string | null>; again: () => Promise<string | null>; change: () => void }) {
  const { say, tap, jolt, ways } = useRoom(), [code, setCode] = useState(""), [busy, setBusy] = useState(false), [wrong, setWrong] = useState(""), [note, setNote] = useState(""), [left, setLeft] = useState(30), [right, setRight] = useState(false), field = useRef<HTMLInputElement>(null);
  useEffect(() => { const c = code.padEnd(6, "–"); say([c.slice(0, 3), c.slice(3)], true); }, [code, say]);
  useEffect(() => { field.current?.focus(); }, []);
  useEffect(() => { if (left <= 0) return; const k = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(k); }, [left]);
  const send = async (c: string) => { if (busy) return; if (c.length < 6) { setWrong(t.wrong.code); field.current?.focus(); return; } setBusy(true); setNote(""); const w = await check(c); if (w === null) { setRight(true); return; } setBusy(false); setWrong(w); jolt(); setCode(""); field.current?.focus(); };
  const type = (v: string) => { const c = v.replace(/\D/g, "").slice(0, 6); setCode(c); setWrong(""); tap(field.current, 0.5); if (c.length === 6 && c !== code) void send(c); };
  const more = async () => { setLeft(30); setWrong(""); setCode(""); const w = await again(); if (w) { setWrong(w); setLeft(5); } else setNote(t.code.resent); field.current?.focus(); };
  return (
    <form className={s.form} noValidate onSubmit={(e) => { e.preventDefault(); void send(code); }}>
      <h1>{t.code.h}</h1><p className={s.note}>{ways.mail === "window" ? t.code.window : t.code.sent.replace("{x}", email)}</p>
      <div className={s.digits} data-busy={busy || undefined} data-bad={wrong ? "" : undefined}>
        <input ref={field} aria-label={t.code.label} name="code" inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code" value={code} readOnly={busy} onChange={(e) => type(e.target.value)} />
        <span aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <b key={i} data-on={i === Math.min(5, code.length) || undefined}>{code[i] ?? ""}</b>)}</span>
      </div>
      <Wrong>{wrong}</Wrong>
      <p role="status" className={s.note}>{right ? t.code.right : busy ? t.code.busy : note}</p>
      <p className={s.other}>{right ? null : left > 0 ? <span>{t.code.wait.replace("{n}", String(left))}</span> : <button type="button" className={s.link} onClick={more}>{t.code.again}</button>}</p>
      <p className={s.other}>{t.code.other} <button type="button" className={s.link} onClick={change}>{t.code.otherGo}</button></p>
    </form>
  );
}
