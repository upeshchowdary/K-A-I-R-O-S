"use client";
/** The frame of a business tool: a side menu, a search that reaches everything, and the one button used every day. */
import { BookOpen, Bell, Calculator, Camera, ClipboardCheck, Home, IndianRupee, Landmark, Leaf, Map as MapIcon, Menu, MessageCircle, Package, Plus, Search, Settings, Sprout, TrendingUp, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFields } from "@/grain/app/data";
import { useI18n } from "@/lib/i18n";
import { fill } from "../words";
import { useHours, useWaiting } from "./data";
import s from "./frame.module.css";

type Id = "today" | "farm" | "maps" | "markets" | "money" | "inputs" | "eye" | "plans" | "grow" | "schemes" | "knowledge" | "actions" | "ask" | "settings";
const GROUPS: { name: "main" | "plan" | "work"; items: { id: Id; href: string; icon: LucideIcon }[] }[] = [
  { name: "main", items: [{ id: "today", href: "/app/today", icon: Home }, { id: "farm", href: "/app/farm", icon: Sprout }, { id: "maps", href: "/app/maps", icon: MapIcon }, { id: "markets", href: "/app/markets", icon: TrendingUp }, { id: "money", href: "/app/money", icon: IndianRupee }, { id: "inputs", href: "/app/inputs", icon: Package }, { id: "eye", href: "/app/eye", icon: Camera }] },
  { name: "plan", items: [{ id: "plans", href: "/app/farm/scenarios", icon: Calculator }, { id: "grow", href: "/app/farm/grow", icon: Leaf }, { id: "schemes", href: "/app/schemes", icon: Landmark }, { id: "knowledge", href: "/app/knowledge", icon: BookOpen }] },
  { name: "work", items: [{ id: "actions", href: "/app/actions", icon: ClipboardCheck }, { id: "ask", href: "/app/ask", icon: MessageCircle }, { id: "settings", href: "/app/more/settings", icon: Settings }] },
];
const ALL = GROUPS.flatMap((g) => g.items);

export function Frame({ children }: { children: ReactNode }) {
  const { d } = useI18n();
  const t = d.inside.desk;
  const path = usePathname();
  const here = ALL.filter((p) => path === p.href || path.startsWith(p.href + "/")).sort((a, b) => b.href.length - a.href.length)[0]?.id;
  const [menu, setMenu] = useState(false);
  const [find, setFind] = useState(false);
  const { now } = useHours();
  const waiting = useWaiting();
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setFind(true); } if (e.key === "Escape") setMenu(false); };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  return (
    <div className={s.frame}>
      <a className={s.skip} href="#page">{t.menu.skip}</a>
      {menu && <button type="button" className={s.veil} aria-label={t.menu.close} onClick={() => setMenu(false)} />}
      <aside className={s.side} data-open={menu || undefined}>
        <div className={s.brand}>
          {/* eslint-disable-next-line @next/next/no-img-element -- the emblem as supplied */}
          <Link href="/" aria-label={t.menu.home}><img src="/day/emblem.webp" alt="" width={30} height={30} />KAIROS</Link>
          <button type="button" className={s.shut} aria-label={t.menu.close} onClick={() => setMenu(false)}><X size={20} /></button>
        </div>
        <Link href="/app/farm" className={s.farm}><span className={s.mark}>K</span><span><strong>{t.farm}</strong><small>{t.sample}</small></span></Link>
        <nav aria-label={t.menu.main}>
          {GROUPS.map((g) => (
            <div key={g.name} className={s.group}>
              {g.name !== "main" && <p>{t.menu[g.name]}</p>}
              <ul>{g.items.map((p) => <li key={p.id}><Link href={p.href} aria-current={p.id === here ? "page" : undefined} onClick={() => setMenu(false)}><p.icon size={18} strokeWidth={1.9} aria-hidden="true" /><span>{t.nav[p.id]}</span>{p.id === "actions" && waiting > 0 && <b>{waiting}</b>}</Link></li>)}</ul>
            </div>
          ))}
        </nav>
      </aside>
      <div className={s.body}>
        <header className={s.top}>
          <button type="button" className={s.burger} aria-label={t.menu.open} aria-expanded={menu} onClick={() => setMenu(true)}><Menu size={22} /></button>
          <button type="button" className={s.search} onClick={() => setFind(true)}><Search size={17} aria-hidden="true" /><span>{t.search.open}</span><kbd>Ctrl K</kbd></button>
          <div className={s.right}>
            {now?.tempC != null && <span className={s.air}><strong>{Math.round(now.tempC)}°</strong> {t.weather.wind.toLowerCase()} {Math.round(now.windKmh ?? 0)} km/h</span>}
            <Link href="/app/more/notifications" className={s.bell} aria-label={d.inside.desk.todo.title}><Bell size={19} strokeWidth={1.9} /><i /></Link>
            <Link href="/app/money/entries/new" className={s.add}><Plus size={17} strokeWidth={2.4} aria-hidden="true" /><span>{t.add}</span></Link>
          </div>
        </header>
        <main id="page" className={s.page}>{children}</main>
      </div>
      {find && <Finder close={() => setFind(false)} />}
    </div>
  );
}

/** Type a few letters, press Enter. */
function Finder({ close }: { close: () => void }) {
  const { d } = useI18n();
  const t = d.inside.desk;
  const router = useRouter();
  const fields = useFields();
  const [q, setQ] = useState("");
  const [on, setOn] = useState(0);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = box.current!; if (!el.open) el.showModal(); }, []);
  const rows = useMemo(() => {
    const all = [...ALL.map((p) => ({ id: p.id as string, name: t.nav[p.id], kind: t.search.page, href: p.href })), ...fields.map((f) => ({ id: f.id, name: f.name.en, kind: t.search.field, href: `/app/farm/fields/${f.id}` })), ...["Guntur", "Tenali", "Ponnur", "Bapatla"].map((y) => ({ id: y, name: y, kind: t.search.yard, href: `/app/markets/mkt-${y.toLowerCase()}` }))];
    const w = q.trim().toLowerCase();
    return (w ? all.filter((r) => r.name.toLowerCase().includes(w)) : all.slice(0, 8)).slice(0, 9);
  }, [q, fields, t]);
  const go = (i: number) => { const r = rows[i]; if (r) { box.current?.close(); router.push(r.href); } };
  return (
    <dialog ref={box} className={s.finder} aria-label={t.search.open} onClose={close} onClick={(e) => e.target === e.currentTarget && box.current?.close()}>
      <div>
        <label><Search size={18} aria-hidden="true" /><input autoFocus value={q} placeholder={t.search.hint} role="combobox" aria-expanded aria-controls="found" aria-activedescendant={rows[on] ? `found-${on}` : undefined} onChange={(e) => { setQ(e.target.value); setOn(0); }} onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOn((k) => (k + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % Math.max(1, rows.length)); } if (e.key === "Enter") { e.preventDefault(); go(on); } }} /></label>
        <ul id="found" role="listbox">{rows.map((r, i) => <li key={r.kind + r.id} id={`found-${i}`} role="option" aria-selected={i === on} onPointerEnter={() => setOn(i)} onClick={() => go(i)}><span>{r.name}</span><small>{r.kind}</small></li>)}</ul>
        {!rows.length && <p>{fill(t.search.none, { q })}</p>}
      </div>
    </dialog>
  );
}
