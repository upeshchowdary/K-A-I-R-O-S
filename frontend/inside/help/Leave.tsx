"use client";
/** Deleting the account itself. The password is asked again, or a new sign-in with Google where there is none: a phone left open must not be enough. */
import { Download, UserRoundX } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Drawer, Field, Ghost, Input, Note, say, Tick } from "@/inside/kit";
import { account } from "@/lib/i18n/account";
import { forget } from "@/lib/mine/device";
import { who } from "@/lib/mine/who";
import { takeCopy } from "./Clear";
import s from "./more.module.css";

const t = account.leave;
type Fault = { code?: string; status?: number };
const reason = (e: Fault) => (e.code && t.wrong[e.code]) || (e.status === 429 ? t.wrong.busy : !e.status ? t.wrong.away : t.wrong.other)!;

export function LeaveSheet({ close }: { close: () => void }) {
  const [way, setWay] = useState<"password" | "google" | null>(null), [secret, setSecret] = useState(""), [sure, setSure] = useState(false), [again, setAgain] = useState(false), [busy, setBusy] = useState(false), [wrong, setWrong] = useState(""), [done, setDone] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => { let on = true; void import("@/lib/auth/client").then(({ auth }) => auth.listAccounts()).then(({ data, error }) => { if (!on) return; if (error || !data) setWrong(t.wrong.away!); else setWay(data.some((a) => a.providerId === "credential") ? "password" : "google"); }).catch(() => { if (on) setWrong(t.wrong.away!); }); return () => { on = false; }; }, []);
  const go = async (e: FormEvent) => {
    e.preventDefault(); if (busy || !way) return; const miss = way === "password" ? (secret ? "" : t.wrong.PASSWORD_REQUIRED!) : sure ? "" : t.wrong.tick!; setWrong(miss); if (miss) { box.current?.querySelector("input")?.focus(); return; }
    setBusy(true); const { auth } = await import("@/lib/auth/client"), { me } = await who(), err: Fault | null = me ? await auth.deleteUser(way === "password" ? { password: secret } : {}).then((r) => r.error, () => ({ status: 0 })) : { status: 0 };
    if (err) { setBusy(false); if (err.code === "SESSION_EXPIRED") setAgain(true); else { setWrong(reason(err)); box.current?.querySelector("input")?.focus(); } return; }
    setDone(true); await forget(me!.id).catch(() => {}); setTimeout(() => location.replace("/"), 1800);
  };
  const google = async () => { setBusy(true); const { auth } = await import("@/lib/auth/client"), { error } = await auth.signIn.social({ provider: "google", callbackURL: `/opening?to=${encodeURIComponent("/app/more/data")}`, errorCallbackURL: "/sign-in" }).catch(() => ({ error: { status: 0 } as Fault })); if (error) { setBusy(false); setWrong(reason(error)); } };
  if (done) return <Drawer low title={t.done} note={t.doneNote} close={() => location.replace("/")}><p role="status" className="sr">{t.done}</p></Drawer>;
  return (
    <Drawer low title={t.h} note={t.lead} close={() => { if (!busy) close(); }}>
      <form noValidate onSubmit={go}><div ref={box} className={s.clear}>
        <ul>{t.what.map((x) => <li key={x}>{x}</li>)}</ul>
        <Note>{t.other}</Note>
        <Button type="button" icon={Download} big onClick={() => { void takeCopy().then(() => say(t.copied)); }}>{t.copy}</Button>
        {again ? <><Note tone="warn">{t.google}</Note>{wrong && <p role="alert">{wrong}</p>}<Button type="button" look="main" big disabled={busy} onClick={() => void google()}>{t.again}</Button></> : !way && !wrong ? <Ghost h="7rem" /> : <>
          {way === "password" ? <Field label={t.password} error={wrong || undefined}>{(a) => <Input {...a} type="password" name="password" autoComplete="current-password" maxLength={128} value={secret} onChange={(e) => { setSecret(e.target.value); setWrong(""); }} />}</Field> : <>{way && <Tick label={t.sure} on={sure} set={(v) => { setSure(v); setWrong(""); }} />}{wrong && <p role="alert">{wrong}</p>}</>}
          {way && <Button type="submit" look="danger" big icon={UserRoundX} disabled={busy}>{busy ? t.busy : t.yes}</Button>}
        </>}
        <Button type="button" look="plain" big disabled={busy} onClick={close}>{t.no}</Button>
      </div></form>
    </Drawer>
  );
}
