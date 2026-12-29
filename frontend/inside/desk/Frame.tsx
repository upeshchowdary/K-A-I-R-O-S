"use client";
/** The frame of a business tool: a side menu, a search that reaches everything, and the one button used every day. */
import { BookOpen, Bell, Ellipsis, Calculator, Camera, ClipboardCheck, Home, IndianRupee, Landmark, LayoutGrid, Leaf, Map as MapIcon, MessageCircle, Package, Plus, Search, Settings, Sprout, TrendingUp, type LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "@/inside/Link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useDemo, useFarm, useFarmSeasons } from "@/grain/app/data";
import { daysTo, useNow, useToday } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { AskButton, usePanel } from "../help/AskPanel";
import { CallBar, CallButton } from "../help/CallBar";
import { OWN, useMarked } from "../land/own";
import { fill, fullDay, shortDay } from "../words";
import { Account } from "./Account";
import { useBooks, useHours, useWaiting } from "./data";
import { Tile } from "./icons";
import { TONE } from "./look";
import { Drawer, Lined } from "./parts";
import s from "./frame.module.css";

/** Fetched while the page rests, or when a hand comes near: it brings the names of every page with it. */
const finder = () => import("./Finder");
const Finder = dynamic(() => finder().then((m) => m.Finder), { ssr: false });
/** What counts the notices reads the whole farm: it comes after the page. */
const Unread = dynamic(() => import("../help/Unread").then((m) => m.Unread), { ssr: false });

type Id = "today" | "farm" | "maps" | "markets" | "money" | "inputs" | "eye" | "plans" | "grow" | "schemes" | "knowledge" | "actions" | "ask" | "settings";
const GROUPS: { name: "main" | "plan" | "work"; items: { id: Id; href: string; icon: LucideIcon }[] }[] = [
  { name: "main", items: [{ id: "today", href: "/app/today", icon: Home }, { id: "farm", href: "/app/farm", icon: Sprout }, { id: "maps", href: "/app/maps", icon: MapIcon }, { id: "markets", href: "/app/markets", icon: TrendingUp }, { id: "money", href: "/app/money", icon: IndianRupee }, { id: "inputs", href: "/app/inputs", icon: Package }, { id: "eye", href: "/app/eye", icon: Camera }] },
  { name: "plan", items: [{ id: "plans", href: "/app/farm/scenarios", icon: Calculator }, { id: "grow", href: "/app/farm/grow", icon: Leaf }, { id: "schemes", href: "/app/schemes", icon: Landmark }, { id: "knowledge", href: "/app/knowledge", icon: BookOpen }] },
  { name: "work", items: [{ id: "actions", href: "/app/actions", icon: ClipboardCheck }, { id: "ask", href: "/app/ask", icon: MessageCircle }, { id: "settings", href: "/app/more/settings", icon: Settings }] },
];
const ALL = GROUPS.flatMap((g) => g.items);
const BAR = (["today", "farm", "markets"] as const).map((id) => ALL.find((p) => p.id === id)!);

const MAIN = ["/app/today", "/app/farm", "/app/markets", "/app/money", "/app/inputs"];
const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;
export function Frame({ children, full }: { children: ReactNode; full?: boolean }) {
  const { d } = useI18n();
  const t = d.inside.desk;
  const path = usePathname();
  const here = ALL.filter((p) => path === p.href || path.startsWith(p.href + "/")).sort((a, b) => b.href.length - a.href.length)[0]?.id;
  // a sheet belongs to the page it was opened on: whatever opens another page, a voice call too, leaves it behind
  const [opened, setOpened] = useState<{ what: "add" | "more"; on: string } | null>(null);
  const sheet = opened?.on === path ? opened.what : null, setSheet = (what: "add" | "more" | null) => setOpened(what && { what, on: path });
  const talk = usePanel().show;
  const clock = useNow().getTime();
  const [find, setFind] = useState(false), [rest, setRest] = useState(false);
  // Once this page is at rest, the other main pages are fetched one by one: changing to them then takes no waiting at all. Not on a slow or paid-by-the-megabyte line.
  const router = useRouter();
  useEffect(() => {
    const line = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection; if (line?.saveData || /2g|3g/.test(line?.effectiveType ?? "")) return;
    let live = true; const t = setTimeout(async () => { for (const to of MAIN) { if (!live) return; router.prefetch?.(to); await new Promise((r) => setTimeout(r, 350)); } }, 3500);
    return () => { live = false; clearTimeout(t); };
  }, [router]);
  const { now } = useHours();
  const waiting = useWaiting().length;
  const marked = useMarked().length, own = useDemo((x) => x.farmId === OWN.farmId);
  const farm = useFarm().data?.name.en.replace(/\s*\(.*$/, "") ?? t.farm;
  useEffect(() => {
    const soon = setTimeout(() => { setRest(true); void finder().catch(() => {}); }, 2500);
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setFind(true); } };
    addEventListener("keydown", key);
    return () => { clearTimeout(soon); removeEventListener("keydown", key); };
  }, []);
  // The dark mark behind the chosen page is one thing that slides, not one per line. It moves only by transform, so it stays smooth while the next page is built.
  const menu = useRef<HTMLElement>(null), first = useRef(path);
  // A press is answered at once, before the next page is there: the mark goes to the chosen line, the chosen link shows it was heard.
  const heard = useRef<() => void>(() => {});
  const press = useCallback((e: MouseEvent) => {
    const a = (e.target as Element).closest?.<HTMLAnchorElement>("a[href]"); if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target || a.origin !== location.origin || a.pathname === location.pathname || !a.pathname.startsWith("/app/")) return;
    heard.current(); const row = a.closest("nav"), nav = row === menu.current ? row : null, was = nav?.style.getPropertyValue("--pill") ?? ""; a.dataset.going = ""; if (row) row.dataset.going = ""; if (nav?.dataset.pill) nav.style.setProperty("--pill", `${a.offsetTop}px`);
    const clear = () => { clearTimeout(late); delete a.dataset.going; if (row) delete row.dataset.going; heard.current = () => {}; }, late = setTimeout(() => { clear(); if (nav && was) nav.style.setProperty("--pill", was); }, 9000); heard.current = clear;
  }, []);
  useIso(() => {
    heard.current();
    if (first.current !== path) document.documentElement.dataset.moved = ""; // from the second page on, panels are simply there: the page itself glides in
    const nav = menu.current, on = nav?.querySelector<HTMLElement>("a[aria-current]"); if (!nav) return;
    const place = () => { if (!on || !on.offsetHeight) { delete nav.dataset.pill; return; } nav.style.setProperty("--pill", `${on.offsetTop}px`); nav.dataset.pill = nav.dataset.pill === undefined ? "still" : "moves"; };
    place(); const settle = requestAnimationFrame(() => { if (nav.dataset.pill) nav.dataset.pill = "moves"; });
    const size = new ResizeObserver(() => { if (on) nav.style.setProperty("--pill", `${on.offsetTop}px`); }); size.observe(nav);
    return () => { cancelAnimationFrame(settle); size.disconnect(); };
  }, [path, here]);
  return (
    <div className={s.frame} data-full={full || undefined} data-talk={talk || undefined} onClickCapture={press}>
      <a className={s.skip} href="#page">{t.menu.skip}</a>
      <aside className={s.side}>
        <div className={s.brand}>
          {/* eslint-disable-next-line @next/next/no-img-element -- the emblem as supplied */}
          <HomeLink name={t.menu.home}><img src="/day/emblem.webp" alt="" width={30} height={30} />KAIROS</HomeLink>
        </div>
        <Link href="/app/farm" className={s.farm}><span className={s.mark}>{farm.charAt(0)}</span><span><strong>{farm}</strong><small>{marked ? (marked === 1 ? d.inside.land.mineOne : fill(d.inside.land.mine, { n: marked })) : own ? d.inside.land.invite.none : t.sample}</small></span></Link>
        <nav ref={menu} aria-label={t.menu.main}>
          <i className={s.pill} aria-hidden="true" />
          {GROUPS.map((g) => (
            <div key={g.name} className={s.group}>
              {g.name !== "main" && <p>{t.menu[g.name]}</p>}
              <ul>{g.items.map((p) => <li key={p.id}><Link href={p.href} data-tour={p.id} aria-current={p.id === here ? "page" : undefined}><p.icon size={18} strokeWidth={1.9} aria-hidden="true" /><span>{t.nav[p.id]}</span>{p.id === "actions" && waiting > 0 && <b>{waiting}</b>}</Link></li>)}</ul>
            </div>
          ))}
        </nav>
        {!own && <SeasonCard />}
      </aside>
      <div className={s.body}>
        <header className={s.top}>
          <div className={s.where}>{/* eslint-disable-next-line @next/next/no-img-element -- the emblem as supplied */}
            <HomeLink name={t.menu.home}><img src="/day/emblem.webp" alt="" width={34} height={34} /></HomeLink><p aria-hidden="true"><strong>{here ? t.nav[here] : ""}</strong><small>{fullDay(clock)}</small></p></div>
          <button type="button" className={s.search} aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K" onPointerEnter={() => void finder().catch(() => {})} onClick={() => setFind(true)}><Search size={17} aria-hidden="true" /><span>{t.search.app}</span><kbd aria-hidden="true">Ctrl K</kbd></button>
          <div className={s.right}>
            {now?.tempC != null && <span className={s.air}><strong>{Math.round(now.tempC)}°</strong> {t.weather.wind.toLowerCase()} {Math.round(now.windKmh ?? 0)} km/h</span>}
            <AskButton />
            <CallButton round named />
            <Link href="/app/more/notifications" className={s.bell}><Bell size={19} strokeWidth={1.9} aria-hidden="true" /><span className="sr">{t.bar.news}</span> {rest && <Unread />}</Link>
            <Account />
            <Link href="/app/money/entries/new" className={s.add}><Plus size={17} strokeWidth={2.4} aria-hidden="true" /><span>{t.add}</span></Link>
          </div>
        </header>
        <CallBar />
        {/* the own farm is another page than the sample: kept in place, the sample's jobs and figures would be seen sliding out of it */}
        <main id="page" key={`${path} ${own}`} tabIndex={-1} className={s.page}>{children}</main>
      </div>
      <nav className={s.dock} aria-label={t.bar.name}>
        {BAR.slice(0, 2).map((p) => <Tab key={p.id} tour={p.id} href={p.href} icon={p.icon} name={t.nav[p.id]} on={p.id === here} />)}
        <button type="button" className={s.plus} data-tour="add" aria-label={t.bar.add} aria-haspopup="dialog" onClick={() => setSheet("add")}><Plus size={25} strokeWidth={2.2} /></button>
        <Tab href={BAR[2]!.href} icon={BAR[2]!.icon} name={t.nav.markets} on={here === "markets"} />
        <button type="button" className={s.tab} aria-haspopup="dialog" onClick={() => setSheet("more")}><Ellipsis size={22} strokeWidth={1.9} aria-hidden="true" /><span>{t.bar.more}</span>{waiting > 0 && <i />}</button>
      </nav>
      {sheet === "add" && <Drawer low title={t.bar.what} close={() => setSheet(null)}><ul className={s.choices}>{ADD.map((a) => <li key={a.id}><Link href={a.href}><Tile big icon={a.icon} tint={a.tint} /><span><strong>{t.bar[a.id]}</strong><small>{t.bar[`${a.id}Note`]}</small></span></Link></li>)}</ul></Drawer>}
      {sheet === "more" && <Drawer low title={t.bar.all} close={() => setSheet(null)}><ul className={s.pages}>{ALL.map((p) => <li key={p.id}><Link href={p.href} aria-current={p.id === here ? "page" : undefined}><Tile big icon={p.icon} tint={p.id === here ? "green" : "plain"} /><span>{t.nav[p.id]}</span>{p.id === "actions" && waiting > 0 && <b>{waiting}</b>}</Link></li>)}<li><Link href="/app/more/home"><Tile big icon={LayoutGrid} tint="plain" /><span>{t.bar.rest}</span></Link></li></ul></Drawer>}
      {find && <Finder close={() => setFind(false)} />}
    </div>
  );
}

/** Out to the front page: a real page load, so the styles of the farm pages stay behind. The browser fades between the two (grain/styles/moves.css). */
// eslint-disable-next-line @next/next/no-html-link-for-pages
const HomeLink = ({ name, children }: { name: string; children: ReactNode }) => <a href="/" aria-label={name}>{children}</a>;

const ADD = [{ id: "sale", href: "/app/money/entries/new?kind=sale", icon: TrendingUp, tint: "blue" }, { id: "cost", href: "/app/money/entries/new?kind=expense", icon: Package, tint: "amber" }, { id: "photo", href: "/app/eye", icon: Camera, tint: "green" }, { id: "ask", href: "/app/ask", icon: MessageCircle, tint: "plain" }] as const;
const Tab = ({ href, icon: I, name, on, tour }: { href: string; icon: LucideIcon; name: string; on: boolean; tour?: string }) => <Link href={href} data-tour={tour} className={s.tab} aria-current={on ? "page" : undefined}><I size={22} strokeWidth={on ? 2.2 : 1.9} aria-hidden="true" /><span>{name}</span></Link>;

/** How far the season has come: every line is five days. */
function SeasonCard() {
  const { d } = useI18n();
  const t = d.inside.desk.season;
  const b = useBooks("ssn-kharif-2026"), season = useFarmSeasons().find((x) => x.id === "ssn-kharif-2026"), began = useDemo((x) => x.seasonNotes["ssn-kharif-2026"]?.sowDate);
  const today = useToday();
  const first = b.entries.at(-1)?.day, last = b.planned.at(-1)?.day;
  if (!first) return null;
  // the same days as the season's own page counts
  const from = began ?? season?.start ?? first, till = season && season.end > from ? season.end : last ?? today;
  const all = Math.max(1, daysTo(from, till)), gone = Math.max(0, Math.min(all, daysTo(from, today)));
  return <div className={s.seasonCard}><p><strong>{t.name}</strong><span>{fill(t.day, { a: gone, b: all })}</span></p><Lined n={all / 5} fills={[{ from: 0, to: gone / 5, tone: TONE.profit }]} /><small>{last && last >= today ? fill(t.last, { day: shortDay(last) }) : t.over}</small></div>;
}
