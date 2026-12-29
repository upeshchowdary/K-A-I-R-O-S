"use client";
import { useId, useState, type ComponentProps, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { account as t } from "@/lib/i18n/account";
import { auth } from "@/lib/auth/client";
import { meant, type Strength } from "./judge";
import { useRoom } from "./Room";
import s from "./account.module.css";

type Input = Omit<ComponentProps<"input">, "onChange" | "value"> & { label: string; value: string; set: (v: string) => void; bad?: string; aside?: ReactNode; under?: ReactNode; end?: ReactNode; ref?: Ref<HTMLInputElement> };
/** One line to fill in. */
export function Line({ label, value, set, bad, aside, under, end, ref, ...rest }: Input) {
  const id = useId();
  return (
    <div className={s.line} data-bad={bad ? "" : undefined}>
      <div className={s.over}><label htmlFor={id}>{label}</label>{aside}</div>
      <div className={s.box}><input ref={ref} id={id} value={value} aria-invalid={!!bad || undefined} aria-describedby={bad || under ? `${id}-u` : undefined} onChange={(e) => set(e.target.value)} {...rest} />{end}</div>
      {(bad || under) && <div id={`${id}-u`} className={s.under}>{bad ? <p key={bad} className={s.bad}>{bad}</p> : under}</div>}
    </div>
  );
}

export function EmailLine({ value, set, bad, ref, autoFocus }: { value: string; set: (v: string) => void; bad?: string; ref?: Ref<HTMLInputElement>; autoFocus?: boolean }) {
  const [left, setLeft] = useState(false), better = left ? meant(value) : null;
  return <Line ref={ref} label={t.email} type="email" name="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} maxLength={254} placeholder={t.emailHint} value={value} set={(v) => { set(v); setLeft(false); }} onBlur={() => setLeft(true)} bad={bad} autoFocus={autoFocus} under={better && <button type="button" className={s.link} onClick={() => set(better)}>{t.meant.replace("{x}", better)}</button>} />;
}

export function SecretLine({ fresh, value, set, bad, aside, how, ref }: { fresh?: boolean; value: string; set: (v: string) => void; bad?: string; aside?: ReactNode; how?: Strength | null; ref?: Ref<HTMLInputElement> }) {
  const [open, setOpen] = useState(false), [caps, setCaps] = useState(false), look = (e: KeyboardEvent) => setCaps(e.getModifierState?.("CapsLock") ?? false);
  return <Line ref={ref} label={fresh ? t.newPassword : t.password} type={open ? "text" : "password"} name={fresh ? "new-password" : "password"} autoComplete={fresh ? "new-password" : "current-password"} autoCapitalize="none" spellCheck={false} maxLength={128} value={value} set={set} bad={bad} aside={aside} onKeyDown={look} onKeyUp={look} onBlur={() => setCaps(false)}
    end={<button type="button" className={s.eye} data-open={open || undefined} aria-label={open ? t.hideIt : t.showIt} title={open ? t.hideIt : t.showIt} onClick={() => setOpen(!open)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /><path className={s.lid} pathLength={1} d="M4 4 20 20" /></svg></button>}
    under={caps ? <p>{t.caps}</p> : fresh && (how ? <p role="status" className={s.how} data-how={how}><i aria-hidden="true" /><i aria-hidden="true" /><i aria-hidden="true" /><span>{t.strength[how]}</span></p> : <p>{t.up.rule}</p>)} />;
}

/** A tick that is written, not shown. */
export const Tick = () => <svg className={s.tick} viewBox="0 0 24 24" aria-hidden="true"><path pathLength={1} d="M5 12.8 10 17.5 19.2 7" /></svg>;
/** One place on the button for what it does, what is being done, and that it is done. */
export function Go({ busy, label, doing }: { busy: boolean; label: string; doing: string }) {
  const { done } = useRoom(), at = busy ? (done ? 2 : 1) : 0;
  return <button type="submit" className={s.go} aria-disabled={busy || undefined} data-at={at}><span aria-hidden={at !== 0 || undefined}>{label}</span><span aria-hidden={at !== 1 || undefined}><i className={s.spin} aria-hidden="true" />{doing}</span><span aria-hidden={at !== 2 || undefined}>{at === 2 && <><Tick />{t.right}</>}</span></button>;
}

export const Wrong = ({ children }: { children?: string }) => <div role="alert" className={s.wrong}>{children && <p key={children}>{children}</p>}</div>;

export function Google({ to, wrong }: { to: string; wrong: (m: string) => void }) {
  const { ways } = useRoom(), [busy, setBusy] = useState(false); if (!ways.google) return null;
  const go = async () => { if (busy) return; setBusy(true); const { error } = await auth.signIn.social({ provider: "google", callbackURL: `/opening?to=${encodeURIComponent(to)}`, errorCallbackURL: `/sign-in?to=${encodeURIComponent(to)}` }).catch(() => ({ error: { status: 0 } })); if (error) { setBusy(false); wrong(reason(error)); } };
  return (
    <>
      <button type="button" className={s.google} onClick={go} aria-disabled={busy || undefined}>
        <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" /><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" /><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" /><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>{t.google}
      </button>
      <p className={s.or}><span>{t.or}</span></p>
    </>
  );
}

/** What went wrong, in words that say what to do next. */
export function reason(e: { code?: string; status?: number } | null | undefined): string {
  const w = t.wrong as Record<string, string>; if (e?.code && w[e.code]) return w[e.code]!;
  return e?.status === 429 ? t.wrong.busy : !e?.status ? t.wrong.away : t.wrong.other;
}
/** Better Auth's calls answer with an error; a lost connection throws. Here both are an answer. */
export async function ask<T extends { error: { code?: string; status?: number } | null }>(p: Promise<T>): Promise<{ code?: string; status?: number } | null> { try { return (await p).error; } catch { return { status: 0 }; } }
export const hop = (el: HTMLInputElement | null) => { el?.focus(); el?.select(); };
