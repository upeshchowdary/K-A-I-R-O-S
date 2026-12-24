"use client";
/** The bar over the land: the name, the pages on one piece of glass, and the way to ask. */
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { Icon, type IconName } from "../Icon";
import s from "./top.module.css";

type Key = "today" | "farm" | "maps" | "markets" | "money" | "inputs" | "eye" | "plans" | "schemes" | "knowledge" | "actions" | "data";
const MAIN: { id: Key; href: string; icon?: IconName }[] = [{ id: "today", href: "/app/today", icon: "today" }, { id: "farm", href: "/app/farm", icon: "farm" }, { id: "maps", href: "/app/maps", icon: "maps" }, { id: "markets", href: "/app/markets", icon: "markets" }, { id: "money", href: "/app/money" }];
const MORE: { id: Key; href: string }[] = [{ id: "inputs", href: "/app/inputs" }, { id: "eye", href: "/app/eye" }, { id: "plans", href: "/app/farm/scenarios" }, { id: "schemes", href: "/app/schemes" }, { id: "knowledge", href: "/app/knowledge" }, { id: "actions", href: "/app/actions" }, { id: "data", href: "/app/settings" }];

/** `css`: the page has no living scene to draw the glass, so the browser does. */
export function Top({ here, css }: { here: Key; css?: boolean }) {
  const { d } = useI18n();
  const t = d.inside.nav;
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!more) return;
    const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element).closest("[data-more], [data-menu]")) setMore(false); };
    addEventListener("pointerdown", away);
    addEventListener("keydown", away);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", away); };
  }, [more]);
  const menu = <AnimatePresence>{more && <motion.div data-menu className={s.menu} initial={{ opacity: 0, scale: 0.94, y: -6 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} transition={{ type: "spring", stiffness: 480, damping: 34 }}><Link className={s.phone} href="/app/money">{t.money}</Link>{MORE.map((p) => <Link key={p.id} href={p.href}>{t[p.id]}</Link>)}</motion.div>}</AnimatePresence>;
  return (
    <>
      <header className={s.top} data-css={css || undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the emblem as supplied */}
        <Link href="/" className={s.brand} aria-label={t.home}><span><img src="/day/emblem.webp" alt="" width={34} height={34} /></span>KAIROS</Link>
        <nav data-glass className={s.nav} aria-label={t.label}>
          {MAIN.map((p) => <Link key={p.id} href={p.href} aria-current={here === p.id ? "page" : undefined}>{t[p.id]}</Link>)}
          <button type="button" data-more aria-expanded={more} onClick={() => setMore(!more)}>{t.more}</button>
          <div className={s.drop}>{menu}</div>
        </nav>
        <Link href="/app/ask" data-glass className={s.ask}><Icon name="mic" size={19} />{t.ask}</Link>
      </header>
      <nav className={s.dock} aria-label={t.label}>
        {MAIN.filter((p) => p.icon).map((p) => <Link key={p.id} href={p.href} aria-current={here === p.id ? "page" : undefined}><Icon name={p.icon!} /><span>{t[p.id]}</span></Link>)}
        <button type="button" data-more aria-expanded={more} onClick={() => setMore(!more)}><Icon name="more" /><span>{t.more}</span></button>
        <div className={s.lift}>{menu}</div>
      </nav>
    </>
  );
}
