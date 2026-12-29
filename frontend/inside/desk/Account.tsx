"use client";
/** Who is signed in. Asked from the browser, after the page: the farm pages themselves are the same for everybody and may be kept near the visitor. */
import { LogOut, UserRound } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { say } from "@/inside/kit";
import { endDemo, inDemo } from "@/lib/auth/demo";
import { account } from "@/lib/i18n/account";
import { who } from "@/lib/mine/who";
import s from "./account.module.css";

interface Me { id?: string; name: string; email: string; demo?: boolean }
export function Account() {
  const t = account.me, path = usePathname(), [me, setMe] = useState<Me | null>(null), box = useRef<HTMLDetailsElement>(null), busy = useRef(false);
  useEffect(() => { let live = true; const look = () => void who().then(({ me: at, sure }) => { if (!live) return; if (at) { endDemo(); setMe(at); } else if (inDemo()) setMe({ name: t.demo, email: t.demoNote, demo: true }); else if (sure) location.replace(`/sign-in?to=${encodeURIComponent(window.location.pathname)}`); /* the session has ended */ }).catch(() => {}); look(); addEventListener("online", look); return () => { live = false; removeEventListener("online", look); }; }, [t]);
  useEffect(() => { if (box.current) box.current.open = false; }, [path]);
  useEffect(() => { const out = (e: Event) => { const d = box.current; if (d?.open && (e instanceof KeyboardEvent ? e.key === "Escape" : !d.contains(e.target as Node))) { d.open = false; if (e instanceof KeyboardEvent) d.querySelector("summary")?.focus(); } }; addEventListener("pointerdown", out); addEventListener("keydown", out); return () => { removeEventListener("pointerdown", out); removeEventListener("keydown", out); }; }, []);
  const leave = async () => { if (me?.demo) { endDemo(); location.replace("/"); return; }
    if (busy.current) return; busy.current = true;
    // everything is saved first; then nothing of this person stays behind in the browser
    const { saveAll, moveOut } = await import("@/lib/mine/device"), { auth } = await import("@/lib/auth/client"); const ok = (await saveAll(me!.id!)) && (await auth.signOut().then((r) => !r.error, () => false)); busy.current = false; if (!ok) { say(t.stay); return; } await moveOut().catch(() => {}); location.replace("/"); };
  if (!me) return <span className={s.wait} aria-hidden="true"><UserRound size={18} strokeWidth={1.9} /></span>; // not known yet, or no connection
  return (
    <details ref={box} className={s.me}>
      <summary aria-label={t.open}>{(me.name.trim() || me.email).charAt(0).toUpperCase()}</summary>
      <div><p><strong>{me.name}</strong><span>{me.email}</span></p>{me.demo ? <a className={s.join} href={`/sign-in?to=${encodeURIComponent(path)}`}>{t.join}</a> : <p className={s.device}>{t.device}</p>}<button type="button" onClick={leave}><LogOut size={17} aria-hidden="true" />{me.demo ? t.end : t.out}</button></div>
    </details>
  );
}
