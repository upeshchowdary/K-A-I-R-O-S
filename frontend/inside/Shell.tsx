"use client";
/** The frame round every inside page: the name, five places, and Ask. */
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { Frame } from "./desk/Frame";
import { Icon, type IconName } from "./Icon";
import s from "./shell.module.css";

type Key = "today" | "farm" | "maps" | "markets" | "money" | "inputs" | "eye" | "plans" | "schemes" | "knowledge" | "actions" | "data";
const MAIN: { id: Key; href: string; icon?: IconName }[] = [{ id: "today", href: "/app/today", icon: "today" }, { id: "farm", href: "/app/farm", icon: "farm" }, { id: "maps", href: "/app/maps", icon: "maps" }, { id: "markets", href: "/app/markets", icon: "markets" }, { id: "money", href: "/app/money" }];
const MORE: { id: Key; href: string }[] = [{ id: "inputs", href: "/app/inputs" }, { id: "eye", href: "/app/eye" }, { id: "plans", href: "/app/farm/scenarios" }, { id: "schemes", href: "/app/schemes" }, { id: "knowledge", href: "/app/knowledge" }, { id: "actions", href: "/app/actions" }, { id: "data", href: "/app/settings" }];
const slide = { type: "spring", stiffness: 480, damping: 38 } as const;

export function Shell({ children }: { children: ReactNode }) {
  const { d } = useI18n();
  const t = d.inside.nav;
  const path = usePathname();
  const here = [...MAIN, ...MORE].find((p) => path.startsWith(p.href))?.id;
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!more) return;
    const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element).closest("[data-more], [data-menu]")) { setMore(false); if (e instanceof KeyboardEvent) document.querySelectorAll<HTMLElement>("[data-more]").forEach((b) => b.offsetParent && b.focus()); } };
    addEventListener("pointerdown", away);
    addEventListener("keydown", away);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", away); };
  }, [more]);
  if (path === "/app/today") return <Frame>{children}</Frame>;
  if (path === "/app/maps") return <main id="page">{children}</main>; // places that fill the screen bring their own bar
  const menu = <AnimatePresence>{more && (
    <motion.div data-menu className={s.menu} initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }} transition={{ type: "spring", stiffness: 520, damping: 36 }}>
      <Link className={s.onlyPhone} href="/app/money" onClick={() => setMore(false)}>{t.money}</Link>
      {MORE.map((p) => <Link key={p.id} href={p.href} onClick={() => setMore(false)}>{t[p.id]}</Link>)}
    </motion.div>
  )}</AnimatePresence>;
  return (
    <MotionConfig reducedMotion="user"><div className={s.shell}>
      <a className={s.skip} href="#page">{t.skip}</a>
      <header className={s.top}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the emblem as supplied */}
        <Link href="/" className={s.brand} aria-label={t.home}><img src="/day/emblem.webp" alt="" width={34} height={34} />KAIROS</Link>
        <nav className={s.nav} aria-label={t.label}>
          {MAIN.map((p) => <Link key={p.id} href={p.href} aria-current={here === p.id ? "page" : undefined}>{here === p.id && <motion.span layoutId="here" className={s.here} transition={slide} />}<span>{t[p.id]}</span></Link>)}
          <button type="button" data-more aria-expanded={more} onClick={() => setMore(!more)}><span>{t.more}</span></button>
          <div className={s.drop}>{menu}</div>
        </nav>
        <Link href="/app/ask" className={s.ask}><Icon name="mic" size={19} />{t.ask}</Link>
      </header>
      <main id="page">{children}</main>
      <nav className={s.tabs} aria-label={t.label}>
        {MAIN.filter((p) => p.icon).map((p) => <Link key={p.id} href={p.href} aria-current={here === p.id ? "page" : undefined}><Icon name={p.icon!} /><span>{t[p.id]}</span></Link>)}
        <button type="button" data-more aria-expanded={more} onClick={() => setMore(!more)}><Icon name="more" /><span>{t.more}</span></button>
        <div className={s.lift}>{menu}</div>
      </nav>
    </div></MotionConfig>
  );
}
