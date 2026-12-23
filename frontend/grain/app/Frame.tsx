"use client";
/** What stays while pages change: the rail on a computer; the top bar and the dock on a phone. */
import Link from "next/link"; import { usePathname, useRouter } from "next/navigation"; import { createContext, useContext, useEffect, useRef, useState, ViewTransition, type ReactNode } from "react"; import { createPortal } from "react-dom";
import { catalog, useDemo, useHydrated } from "./data"; import { Icon } from "./icons"; import { PLACES, RAIL, RAIL_FOOT, TABS, placeOf, tabOf, upFrom, type PlaceId } from "./nav"; import { Btn, Sheet, type BtnProps } from "./ui"; import s from "./frame.module.css";

const Slot = createContext<HTMLElement | null>(null); const Task = createContext<(on: boolean) => void>(() => {}); const Talk = createContext<{ ask: () => void; call: () => void }>({ ask: () => {}, call: () => {} });
export const useTalk = () => useContext(Talk);
const HOME = "/app/today";

export function Frame({ children, onAsk, onCall, calling }: { children: ReactNode; onAsk?: () => void; onCall?: () => void; calling?: ReactNode }) {
  const path = usePathname(), router = useRouter(); const here = placeOf(path), tab = tabOf(path), up = upFrom(path); const [slot, setSlot] = useState<HTMLElement | null>(null); const [task, setTask] = useState(false); const [all, setAll] = useState(false); const top = useRef<HTMLElement>(null), dock = useRef<HTMLElement>(null); const [name, setName] = useState("");
  const talk = { ask: onAsk ?? (() => router.push("/app/ask")), call: onCall ?? (() => router.push("/app/ask?call=1")) }; const hydrated = useHydrated(); const read = useDemo((x) => x.readNotifications); const acts = useDemo((x) => x.actions); const unread = hydrated ? catalog.NOTIFICATIONS.filter((n) => !read.includes(n.id)).length : 0; const waiting = hydrated ? catalog.ACTIONS.filter((a) => ["PREVIEWED", "RECONCILIATION_REQUIRED"].includes(acts[a.id]?.state ?? a.initial)).length : 0; const count: Partial<Record<PlaceId, number>> = { notifications: unread, actions: waiting };
  // the page's own name moves into the top bar when it has scrolled under it; the Ask bar steps aside while reading down and returns on the way up
  useEffect(() => {
    setAll(false); const h = document.querySelector<HTMLElement>("#main h1"); setName(h?.dataset.short ?? h?.innerText ?? ""); delete top.current?.dataset.solid; delete dock.current?.dataset.tuck; let last = scrollY, acc = 0; const io = h ? new IntersectionObserver(([e]) => { if (top.current) { if (!e!.isIntersecting && e!.boundingClientRect.top < 60) top.current.dataset.solid = ""; else delete top.current.dataset.solid; } }, { rootMargin: "-52px 0px 0px" }) : null; if (h) io!.observe(h);
    const sc = () => { const y = scrollY, d = y - last; last = y; acc = Math.sign(d) === Math.sign(acc) ? acc + d : d; if (!dock.current) return; if (y < 80 || acc < -24) delete dock.current.dataset.tuck; else if (acc > 40) dock.current.dataset.tuck = ""; }; addEventListener("scroll", sc, { passive: true }); return () => { io?.disconnect(); removeEventListener("scroll", sc); };
  }, [path]);
  const item = (id: PlaceId) => <Link key={id} className={s.item} href={PLACES[id].href} aria-current={here === id ? "page" : undefined}><Icon name={PLACES[id].icon} on={here === id} size={22} /><span>{PLACES[id].name}</span>{count[id] ? <b aria-label={`${count[id]} waiting`}>{count[id]}</b> : null}</Link>;
  // eslint-disable-next-line @next/next/no-img-element -- the logo exactly as supplied
  const logo = <img src="/story/v2/logo-480.webp" alt="KAIROS" width={480} height={188} />;
  return <Slot.Provider value={slot}><Task.Provider value={setTask}><Talk.Provider value={talk}>
    <div className={`k ${s.frame}`} data-task={task || undefined}>
      <a className={s.skip} href="#main">Skip to the page</a>{calling}
      <aside className={s.rail}><Link className={s.logo} href={HOME}>{logo}</Link><nav aria-label="Pages">{RAIL.map((g) => <div key={g[0]} className={s.group}>{g.map(item)}</div>)}</nav><div className={s.push}><div className={s.askrail}><button type="button" onClick={talk.ask}><Icon name="ask" size={22} />Ask KAIROS</button><button type="button" aria-label="Call KAIROS" onClick={talk.call}><Icon name="call" size={22} /></button></div><nav aria-label="Account and help" className={`${s.group} ${s.small}`}>{RAIL_FOOT.map(item)}</nav></div></aside>
      <header ref={top} className={s.top}>{up ? <Link href={up.href} transitionTypes={["back"]} aria-label={`Back to ${up.name}`}><Icon name="back" /></Link> : <Link className={s.mark} href={HOME}>{logo}</Link>}<span className={s.name} aria-hidden="true">{name}</span><button type="button" onClick={() => setAll(true)} aria-haspopup="dialog"><Icon name="all" size={22} />All</button></header>
      <main id="main" className={s.main} tabIndex={-1}>{children}</main>
      <footer ref={dock} className={s.dock}><div className={s.act}><div ref={setSlot} className={s.slot} /><button type="button" className={s.say} onClick={talk.ask}><Icon name="ask" size={22} />Ask KAIROS</button><button type="button" className={s.mic} aria-label="Speak to KAIROS" onClick={talk.call}><Icon name="mic" /></button></div><nav className={s.tabs} aria-label="Main pages">{TABS.map((t) => <Link key={t.id} className={s.tab} href={PLACES[t.id].href} aria-current={tab === t.id ? "page" : undefined}><Icon name={PLACES[t.id].icon} on={tab === t.id} />{t.name}</Link>)}</nav></footer>
      <Sheet open={all} onClose={() => setAll(false)} title="All pages" height="88dvh"><nav className={s.all} aria-label="All pages">{[...RAIL.flat(), "ask" as const, ...RAIL_FOOT].map((id) => <Link key={id} href={PLACES[id].href} aria-current={here === id ? "page" : undefined} onClick={() => setAll(false)}><Icon name={PLACES[id].icon} on={here === id} size={26} /><strong>{PLACES[id].name}{count[id] ? `, ${count[id]} waiting` : ""}</strong><small>{PLACES[id].says}</small></Link>)}</nav></Sheet>
    </div></Talk.Provider></Task.Provider></Slot.Provider>;
}

/** The page's one main button. On a phone it sits in the dock under the thumb; on a computer it stands where you put it. */
export function Main(p: BtnProps) { const slot = useContext(Slot); return <><div className={s.inline}><Btn kind="main" big {...p} /></div>{slot && createPortal(<Btn kind="main" big block {...p} />, slot)}</>; }
/** Forms, checks and the camera: the five tabs step away so nothing is left by accident. */
export function useTask(on = true) { const set = useContext(Task); useEffect(() => { set(on); return () => set(false); }, [on, set]); }

/** One page. With `stage`, a picture of the real thing on top and white paper under it; without, plain paper with a name. */
export function Screen({ title, lead, stage, tone = "light", head, aside, children, height, short }: { title: string; /** a shorter name for the phone's top bar */ short?: string; lead?: ReactNode; stage?: ReactNode; tone?: "light" | "dark"; head?: ReactNode; aside?: ReactNode; children?: ReactNode; height?: string }) {
  const up = upFrom(usePathname()); const back = up && <Link className={s.back} href={up.href} transitionTypes={["back"]}><Icon name="back" size={18} />{up.name}</Link>;
  const body = <div className={s.sheet}><div className={s.wrap}>{!stage && <header className={`${s.plain} ${s.title}`}>{back}<div className={s.bar}><h1 data-short={short}>{title}</h1>{aside}</div>{lead && <p>{lead}</p>}</header>}{children}</div></div>;
  return <>{stage && <ViewTransition name="k-stage" share="auto" default="none"><section className={s.stage} data-stage={tone} data-tone={tone} style={{ "--sh": height ?? "auto" } as React.CSSProperties}>{stage}<div className={s.under}>{back}{head}</div></section></ViewTransition>}
    <ViewTransition enter={{ deeper: "k-deeper", back: "k-back", default: "none" }} exit={{ deeper: "k-deeper", back: "k-back", default: "none" }} default="none">{body}</ViewTransition></>;
}
export { s as frameStyles };
