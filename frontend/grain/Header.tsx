"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getLenis } from "./lib/stage";
import { Arrow } from "./ui";
import s from "./header.module.css";

const LINKS = [{ href: "/#delta", label: "The delta" }, { href: "/#leaf", label: "The leaf" }, { href: "/#ledger", label: "The money" }, { href: "/features", label: "Features" }, { href: "/about", label: "About" }];

/** The logo sits on a white tag, like the paper tag on a sack: it reads on every ground without being altered. */
export function Header() {
  const path = usePathname(); const [open, setOpen] = useState(false); const [away, setAway] = useState(false); const last = useRef(0); const menu = useRef<HTMLDivElement>(null); const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const on = () => { const y = scrollY; if (Math.abs(y - last.current) < 6) return; setAway(y > last.current && y > innerHeight * 0.6); last.current = y; };
    addEventListener("scroll", on, { passive: true }); return () => removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    if (!open) return; getLenis()?.stop(); menu.current?.querySelector("a")?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    addEventListener("keydown", key); return () => { removeEventListener("keydown", key); getLenis()?.start(); };
  }, [open]);
  return (
    <header className={s.head} data-away={(away && !open) || undefined} data-open={open || undefined}>
      <Link className={s.tag} href="/" aria-label="KAIROS, home">{/* eslint-disable-next-line @next/next/no-img-element -- the logo exactly as supplied */}
        <img src="/brand/kairos-logo-480.webp" alt="" width={480} height={160} /></Link>
      <nav className={s.nav} aria-label="Main">{LINKS.map((l) => <Link key={l.href} href={l.href} aria-current={path === l.href ? "page" : undefined}><span>{l.label}</span></Link>)}<a className={s.demo} href="/app/today">Open the demo <Arrow /></a></nav>
      <button ref={btn} type="button" className={s.toggle} aria-expanded={open} aria-controls="g-menu" onClick={() => setOpen(!open)}>{open ? "Close" : "Menu"}</button>
      <div ref={menu} id="g-menu" className={s.menu} hidden={!open}>{LINKS.map((l) => <Link key={l.href} href={l.href} aria-current={path === l.href ? "page" : undefined} onClick={() => setOpen(false)}>{l.label}</Link>)}<a className="g-btn" href="/app/today">Open the demo <Arrow /></a></div>
    </header>
  );
}
