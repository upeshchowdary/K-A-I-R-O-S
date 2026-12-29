"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { auth, safeTo } from "@/lib/auth/client";
import { endDemo, startDemo } from "@/lib/auth/demo";
import { enterDemo, moveIn, newInDemo } from "@/lib/mine/device";
import { account as t } from "@/lib/i18n/account";
import { Code } from "./Code";
import { clean, isEmail, strength, type Strength } from "./judge";
import { Arrow } from "@/grain/ui";
import { ask, EmailLine, Go, Google, hop, Line, reason, SecretLine, Wrong } from "./parts";
import { goes, useRoom, useSun } from "./Room";
import s from "./account.module.css";

/** Signed in: full morning, the way leads into the field, then the farm opens. A real page load, so the styles of these pages stay behind. */
function useOpen(to?: string) { const { leave } = useRoom(); return async (demo = false, user?: string) => {
  if (demo) newInDemo();
  // whose things lie in this browser is settled before the farm opens; if that fails, the farm page tries again and says so
  const ready = demo ? enterDemo() : (user ? Promise.resolve(user) : auth.getSession().then((r) => r.data?.user.id)).then((id) => (id ? moveIn(id) : false)); if (demo) startDemo(); else endDemo();
  await Promise.all([ready.catch(() => {}), leave()]); location.assign(safeTo(to)); }; }
/** After Google: nothing to fill in, only a moment to bring this person's things. */
export function Opening({ user, to }: { user: string; to?: string }) {
  const open = useOpen(to), once = useRef(false);
  useEffect(() => { if (once.current) return; once.current = true; void open(false, user); }, [open, user]);
  return <div className={s.form}><h1>{t.mine.opening}</h1><p className={s.note}>{t.mine.openingNote}</p></div>;
}
/** One press and in: no email, no account, the sample farm. */
function Demo({ to }: { to?: string }) {
  const open = useOpen(to), [busy, setBusy] = useState(false);
  return <div className={s.demo}><button type="button" aria-disabled={busy || undefined} onClick={() => { if (busy) return; setBusy(true); void open(true); }}><span><strong>{busy ? t.demo.busy : t.demo.go}</strong><small>{t.demo.note}</small></span><Arrow /></button></div>;
}
const Closed = ({ to }: { to?: string }) => <div className={s.form}><h1>{t.none.h}</h1><p className={s.note}>{t.none.note}</p><Demo to={to} /></div>;

export function SignIn({ to, failed }: { to?: string; failed?: string }) {
  const { ways, cloud, email, setEmail } = useRoom(), open = useOpen(to), [secret, setSecret] = useState(""), [busy, setBusy] = useState(false), [bad, setBad] = useState<{ email?: string; secret?: string }>({}), [wrong, setWrong] = useState(failed ? t.wrong.google : ""), mailBox = useRef<HTMLInputElement>(null), secretBox = useRef<HTMLInputElement>(null);
  useSun(0.5 + (isEmail(email) ? 0.08 : 0) + (secret ? 0.08 : 0));
  if (!ways.open) return <Closed to={to} />;
  const go = async (e: FormEvent) => {
    e.preventDefault(); if (busy) return; setWrong(""); const b = { email: isEmail(email) ? undefined : t.wrong.email, secret: secret ? undefined : t.wrong.password }; setBad(b); if (b.email || b.secret) { cloud(); hop(b.email ? mailBox.current : secretBox.current); return; }
    setBusy(true); const err = await ask(auth.signIn.email({ email: clean(email), password: secret })); if (!err) { void open(); return; }
    setBusy(false); setWrong(err.code === "INVALID_EMAIL_OR_PASSWORD" && ways.google ? t.wrong.matchGoogle : reason(err)); cloud(); hop(secretBox.current);
  };
  return (
    <form className={s.form} noValidate onSubmit={go}>
      <h1>{t.in.h}</h1><p className={s.note}>{t.in.note}</p>
      <Google to={safeTo(to)} wrong={setWrong} />
      <EmailLine ref={mailBox} value={email} set={(v) => { setEmail(v); setBad((b) => ({ ...b, email: undefined })); }} bad={bad.email} />
      <SecretLine ref={secretBox} value={secret} set={(v) => { setSecret(v); setBad((b) => ({ ...b, secret: undefined })); }} bad={bad.secret} aside={ways.mail !== "none" && <Link href={goes("/forgot", to)}>{t.in.forgot}</Link>} />
      <Wrong>{wrong}</Wrong><Go busy={busy} label={t.in.go} doing={t.in.busy} />
      <Demo to={to} />
    </form>
  );
}

/** The better the password, the higher the sun. */
const HIGH: Record<Strength, number> = { weak: 0.5, fair: 0.62, strong: 0.76 };

/** `google`: somebody new whom Google has just named, so the email is known and proved; null when that was too long ago. */
export function SignUp({ to, google }: { to?: string; google?: { email: string; name: string } | null }) {
  const { ways, cloud, email: typed, setEmail } = useRoom(), email = google?.email ?? typed, open = useOpen(to), [name, setName] = useState(google?.name ?? ""), [secret, setSecret] = useState(""), [busy, setBusy] = useState(false), [bad, setBad] = useState<{ name?: string; email?: string; secret?: string }>({}), [wrong, setWrong] = useState(google === null ? t.wrong.GOOGLE_TOO_LATE : "");
  const nameBox = useRef<HTMLInputElement>(null), mailBox = useRef<HTMLInputElement>(null), secretBox = useRef<HTMLInputElement>(null);
  const how = secret ? strength(secret, [name, email]) : null; useSun(how ? HIGH[how] : 0.42);
  if (!ways.open) return <Closed to={to} />;
  const go = async (e: FormEvent) => {
    e.preventDefault(); if (busy) return; setWrong(""); const b = { name: name.trim() ? undefined : t.wrong.name, email: isEmail(email) ? undefined : t.wrong.email, secret: secret.length >= 8 ? undefined : t.wrong.short }; setBad(b); const first = (["name", "email", "secret"] as const).find((k) => b[k]); if (first) { cloud(); hop({ name: nameBox, email: mailBox, secret: secretBox }[first].current); return; }
    setBusy(true); const err = await ask<{ error: { code?: string; status?: number } | null }>(google ? auth.$fetch("/google/finish", { method: "POST", body: { name: name.trim(), password: secret } }) : auth.signUp.email({ name: name.trim(), email: clean(email), password: secret })); if (!err) { void open(); return; } setBusy(false); setWrong(reason(err)); cloud();
  };
  return (
    <form className={s.form} noValidate onSubmit={go}>
      <h1>{google ? t.join.h : t.up.h}</h1><p className={s.note}>{google ? t.join.note.replace("{x}", google.email) : t.up.note}</p>
      {google ? <input className="g-sr" type="email" name="email" autoComplete="username" value={google.email} readOnly tabIndex={-1} aria-hidden="true" /> : <Google to={safeTo(to)} wrong={setWrong} />}
      <Line ref={nameBox} label={t.name} name="name" autoComplete="nickname" autoCapitalize="none" maxLength={40} value={name} set={(v) => { setName(v); setBad((b) => ({ ...b, name: undefined })); }} bad={bad.name} />
      {!google && <EmailLine ref={mailBox} value={email} set={(v) => { setEmail(v); setBad((b) => ({ ...b, email: undefined })); }} bad={bad.email} />}
      <SecretLine ref={secretBox} fresh value={secret} set={(v) => { setSecret(v); setBad((b) => ({ ...b, secret: undefined })); }} bad={bad.secret} how={how} />
      <Wrong>{wrong}</Wrong><Go busy={busy} label={t.up.go} doing={t.up.busy} />
      {google && <p className={s.other}>{t.join.other} <Link href={goes("/sign-in", to)}>{t.join.otherGo}</Link></p>}
    </form>
  );
}
export function Forgot({ to }: { to?: string }) {
  const { ways, cloud, email, setEmail } = useRoom(), open = useOpen(to), [at, setAt] = useState<"email" | "code" | "fresh">("email"), [otp, setOtp] = useState(""), [secret, setSecret] = useState(""), [busy, setBusy] = useState(false), [bad, setBad] = useState<string>(), [wrong, setWrong] = useState(""), box = useRef<HTMLInputElement>(null), fresh = useRef<HTMLInputElement>(null);
  useEffect(() => { if (at === "fresh") fresh.current?.focus(); }, [at]);
  if (!ways.open) return <Closed to={to} />;
  if (ways.mail === "none") return <div className={s.form}><h1>{t.forgot.h}</h1><p className={s.note}>{t.forgot.none}</p><p className={s.other}><Link href={goes("/sign-in", to)}>{t.forgot.otherGo}</Link></p></div>;
  const send = async () => { const e = await ask(auth.emailOtp.requestPasswordReset({ email: clean(email) })); return e && reason(e); };
  if (at === "code") return <Code email={clean(email)} again={send} change={() => setAt("email")} check={async (c) => { const e = await ask(auth.emailOtp.checkVerificationOtp({ email: clean(email), otp: c, type: "forget-password" })); if (e) return reason(e); setOtp(c); setWrong(""); setBad(undefined); return null; }} right={() => setAt("fresh")} />;
  if (at === "fresh") return (
    <form key="fresh" className={s.form} noValidate onSubmit={async (e) => {
      e.preventDefault(); if (busy) return; if (secret.length < 8) { setBad(t.wrong.short); cloud(); hop(fresh.current); return; } setBusy(true); setWrong(""); setBad(undefined);
      const err = await ask(auth.emailOtp.resetPassword({ email: clean(email), otp, password: secret })); if (err) { setBusy(false); cloud(); setWrong(reason(err)); return; }
      const e2 = await ask(auth.signIn.email({ email: clean(email), password: secret })); if (e2) { location.replace("/sign-in"); return; } void open();
    }}>
      <Light at={secret ? 0.18 + HIGH[strength(secret, [email])] : 0.68} />
      <h1>{t.fresh.h}</h1><p className={s.note}>{t.fresh.note}</p>
      <input className="g-sr" type="email" name="email" autoComplete="username" value={clean(email)} readOnly tabIndex={-1} aria-hidden="true" />
      <SecretLine ref={fresh} fresh value={secret} set={(v) => { setSecret(v); setBad(undefined); }} bad={bad} how={secret ? strength(secret, [email]) : null} />
      <Wrong>{wrong}</Wrong><Go busy={busy} label={t.fresh.go} doing={t.fresh.busy} />
      {wrong && <p className={s.other}><button type="button" className={s.link} onClick={() => { setWrong(""); setAt("email"); }}>{t.code.again}</button></p>}
    </form>
  );
  return (
    <form key="email" className={s.form} noValidate onSubmit={async (e) => { e.preventDefault(); if (busy) return; setWrong(""); if (!isEmail(email)) { setBad(t.wrong.email); cloud(); hop(box.current); return; } setBad(undefined); setBusy(true); const w = await send(); setBusy(false); if (w) { setWrong(w); cloud(); } else setAt("code"); }}>
      <Light at={isEmail(email) ? 0.2 : 0.12} />
      <h1>{t.forgot.h}</h1><p className={s.note}>{t.forgot.note}</p>
      <EmailLine ref={box} value={email} set={(v) => { setEmail(v); setBad(undefined); }} bad={bad} />
      <Wrong>{wrong}</Wrong><Go busy={busy} label={t.forgot.go} doing={t.forgot.busy} />
      <p className={s.other}>{t.forgot.other} <Link href={goes("/sign-in", to)}>{t.forgot.otherGo}</Link></p>
    </form>
  );
}
/** Only the step on the panel moves the sun; the code has its own. */
function Light({ at }: { at: number }) { useSun(at); return null; }
