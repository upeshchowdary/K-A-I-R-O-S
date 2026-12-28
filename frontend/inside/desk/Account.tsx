"use client";
/** Who is signed in. Asked from the browser, after the page: the farm pages themselves are the same for everybody and may be kept near the visitor. */
import { LogOut, UserRound } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { say } from "@/inside/kit";
import { endDemo, inDemo } from "@/lib/auth/demo";
import { account } from "@/lib/i18n/account";
import s from "./account.module.css";

interface Me { name: string; email: string; demo?: boolean }
export function Account() {
  const t = account.me, path = usePathname(), [me, setMe] = useState<Me | null>(null), box = useRef<HTMLDetailsElement>(null);
  useEffect(() => { let live = true; void import("@/lib/auth/client").then(({ auth }) => auth.getSession()).then(({ data, error }) => { if (!live) return; if (data) { endDemo(); setMe({ name: data.user.name, email: data.user.email }); } else if (inDemo()) setMe({ name: t.demo, email: t.demoNote, demo: true }); else if (!error) location.replace(`/sign-in?to=${encodeURIComponent(window.location.pathname)}`); /* the session has ended */ }).catch(() => {}); return () => { live = false; }; }, [t]);
  useEffect(() => { if (box.current) box.current.open = false; }, [path]);
  useEffect(() => { const out = (e: Event) => { const d = box.current; if (d?.open && (e instanceof KeyboardEvent ? e.key === "Escape" : !d.contains(e.target as Node))) { d.open = false; if (e instanceof KeyboardEvent) d.querySelector("summary")?.focus(); } }; addEventListener("pointerdown", out); addEventListener("keydown", out); return () => { removeEventListener("pointerdown", out); removeEventListener("keydown", out); }; }, []);
  const leave = async () => { if (me?.demo) { endDemo(); location.replace("/"); return; } const { auth } = await import("@/lib/auth/client"); const ok = await auth.signOut().then((r) => !r.error, () => false); if (ok) location.replace("/"); else say(t.stay); };
  if (!me) return <span className={s.wait} aria-hidden="true"><UserRound size={18} strokeWidth={1.9} /></span>; // not known yet, or no connection
  return (
    <details ref={box} className={s.me}>
      <summary aria-label={t.open}>{(me.name.trim() || me.email).charAt(0).toUpperCase()}</summary>
      <div><p><strong>{me.name}</strong><span>{me.email}</span></p>{me.demo ? <a className={s.join} href={`/sign-in?to=${encodeURIComponent(path)}`}>{t.join}</a> : <p className={s.device}>{t.device}</p>}<button type="button" onClick={leave}><LogOut size={17} aria-hidden="true" />{me.demo ? t.end : t.out}</button></div>
    </details>
  );
}
