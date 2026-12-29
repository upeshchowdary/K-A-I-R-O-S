"use client";
/**
 * The parts every inside page is made of. Panels, tables, charts, counted lines, tabs and the drawer live in ../desk/parts;
 * this file adds the page head, buttons, form fields, steps, lists, empty states and the note that slips in after something is saved.
 */
import { ArrowLeft, Check, ChevronRight, Minus, Plus, Search as SearchIcon, X, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "@/inside/Link";
import { useEffect, useId, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { create } from "zustand";
import { useI18n } from "@/lib/i18n";
import { Tile, type Tint } from "../desk/icons";
import s from "./kit.module.css";

export { Badge, Drawer, Legend, Lined, Lines, Panel, Row, slide, Spark, Tabs, useSeen, useSort } from "../desk/parts";
export { Tile, type Tint } from "../desk/icons";
export { default as desk } from "../desk/desk.module.css";
export { default as kit } from "./kit.module.css";

/** Title, one plain sentence, where it came from, and the page's main button. */
export function PageHead({ title, note, back, children }: { title: ReactNode; note?: ReactNode; back?: { href: string; label: string }; children?: ReactNode }) {
  return <header className={s.head}><div>{back && <Link className={s.back} href={back.href}><ArrowLeft size={16} aria-hidden="true" />{back.label}</Link>}<h1>{title}</h1>{note && <p>{note}</p>}</div>{children && <div className={s.acts}>{children}</div>}</header>;
}

type Look = "main" | "soft" | "plain" | "danger";
export function Button({ look = "soft", icon: I, big, children, className, ...p }: ComponentProps<"button"> & { look?: Look; icon?: LucideIcon; big?: boolean }) {
  return <button type="button" {...p} className={`${s.button} ${className ?? ""}`} data-look={look} data-big={big || undefined}>{I && <I size={18} strokeWidth={2.1} aria-hidden="true" />}{children}</button>;
}
export function ButtonLink({ look = "soft", icon: I, big, children, className, ...p }: ComponentProps<typeof Link> & { look?: Look; icon?: LucideIcon; big?: boolean }) {
  return <Link {...p} className={`${s.button} ${className ?? ""}`} data-look={look} data-big={big || undefined}>{I && <I size={18} strokeWidth={2.1} aria-hidden="true" />}{children}</Link>;
}

/** A name, the field itself, and below it either the mistake or a hint. `children` gets the id and the description's id. */
export function Field({ label, hint, error, optional, children }: { label: string; hint?: ReactNode; error?: string; optional?: boolean; children: (a: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }) => ReactNode }) {
  const id = useId();
  const { d } = useI18n();
  const about = error || hint ? `${id}-about` : undefined;
  return <div className={s.field} data-bad={error ? "" : undefined}><label htmlFor={id}>{label}{optional && <small>{d.inside.kit.optional}</small>}</label>{children({ id, "aria-describedby": about, ...(error ? { "aria-invalid": true as const } : {}) })}{about && <p id={about} role={error ? "alert" : undefined}>{error ?? hint}</p>}</div>;
}
export const Input = ({ before, after, ...p }: ComponentProps<"input"> & { before?: ReactNode; after?: ReactNode }) => <span className={s.input}>{before && <b>{before}</b>}<input {...p} />{after && <b>{after}</b>}</span>;
export const Area = (p: ComponentProps<"textarea">) => <span className={s.input}><textarea rows={3} {...p} /></span>;
export const Select = ({ children, ...p }: ComponentProps<"select">) => <span className={s.input} data-select=""><select {...p}>{children}</select></span>;
/** A whole number of something, with large buttons for a thumb. */
export function Stepper({ value, set, min = 0, max = 9999, step = 1, unit, label }: { value: number; set: (n: number) => void; min?: number; max?: number; step?: number; unit?: string; label: string }) {
  const { d } = useI18n();
  const go = (by: number) => set(Math.min(max, Math.max(min, Math.round((value + by) * 100) / 100)));
  return <span className={s.stepper} role="group" aria-label={label}><button type="button" aria-label={d.inside.kit.less} disabled={value <= min} onClick={() => go(-step)}><Minus size={18} /></button><output aria-live="polite">{value.toLocaleString("en-IN")}{unit && <small>{unit}</small>}</output><button type="button" aria-label={d.inside.kit.more} disabled={value >= max} onClick={() => go(step)}><Plus size={18} /></button></span>;
}
/** One answer out of a few, all in sight. */
export function Choice<T extends string>({ label, items, on, set, wide }: { label: string; items: { id: T; label: string; note?: string; icon?: LucideIcon; tint?: Tint; off?: boolean }[]; on: T | null; set: (v: T) => void; wide?: boolean }) {
  const name = useId();
  return <fieldset className={s.choice} data-wide={wide || undefined}><legend className="sr">{label}</legend>{items.map((x) => <label key={x.id} data-on={on === x.id || undefined}><input type="radio" name={name} checked={on === x.id} disabled={x.off} onChange={() => set(x.id)} />{x.icon && <Tile icon={x.icon} tint={x.tint ?? "plain"} />}<span><strong>{x.label}</strong>{x.note && <small>{x.note}</small>}</span>{wide && <i aria-hidden="true"><Check size={14} strokeWidth={3} /></i>}</label>)}</fieldset>;
}
export const Switch = ({ label, note, on, set }: { label: string; note?: ReactNode; on: boolean; set: (v: boolean) => void }) => <label className={s.switch}><span><strong>{label}</strong>{note && <small>{note}</small>}</span><input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} /><i aria-hidden="true" /></label>;
export const Tick = ({ label, note, on, set }: { label: ReactNode; note?: ReactNode; on: boolean; set: (v: boolean) => void }) => <label className={s.tickline}><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /><i aria-hidden="true"><Check size={14} strokeWidth={3} /></i><span><strong>{label}</strong>{note && <small>{note}</small>}</span></label>;
export function Search({ value, set, label }: { value: string; set: (v: string) => void; label: string }) {
  const { d } = useI18n();
  return <span className={s.search}><SearchIcon size={18} aria-hidden="true" /><input type="search" value={value} placeholder={label} aria-label={label} onChange={(e) => set(e.target.value)} />{value && <button type="button" aria-label={d.inside.kit.clear} onClick={() => set("")}><X size={16} /></button>}</span>;
}
/** Where a longer form has got to. */
export const Steps = ({ names, at }: { names: string[]; at: number }) => <ol className={s.steps}>{names.map((n, i) => <li key={n} data-done={i < at || undefined} aria-current={i === at ? "step" : undefined}><i>{i < at ? <Check size={13} strokeWidth={3} /> : i + 1}</i><span>{n}</span></li>)}</ol>;

/** One line of a list: what, a little about it, and its figure or state. It is a link, a button or plain. */
export function Item({ icon, tint, title, note, end, endNote, href, onClick, best }: { icon?: LucideIcon; tint?: Tint; title: ReactNode; note?: ReactNode; end?: ReactNode; endNote?: ReactNode; href?: string; onClick?: () => void; best?: boolean }) {
  const inside = <>{icon && <Tile icon={icon} tint={tint} />}<span className={s.words}><strong>{title}</strong>{note && <small>{note}</small>}</span>{(end || endNote) && <span className={s.end}>{end && <strong>{end}</strong>}{endNote && <small>{endNote}</small>}</span>}{(href || onClick) && <ChevronRight className={s.go} size={17} aria-hidden="true" />}</>;
  return <li className={s.item} data-best={best || undefined}>{href ? <Link href={href}>{inside}</Link> : onClick ? <button type="button" onClick={onClick}>{inside}</button> : <div>{inside}</div>}</li>;
}
export const List = ({ children, label }: { children: ReactNode; label?: string }) => <ul className={s.list} aria-label={label}>{children}</ul>;

/** Nothing here yet: what this place is for, and the one thing to do first. */
export const Empty = ({ icon: I, title, note, children }: { icon: LucideIcon; title: string; note?: ReactNode; children?: ReactNode }) => <div className={s.empty}><span aria-hidden="true"><I size={26} strokeWidth={1.7} /></span><strong>{title}</strong>{note && <p>{note}</p>}{children}</div>;
export const Ghost = ({ h = "14rem" }: { h?: string }) => { const { d } = useI18n(); return <div className={s.ghost} role="status" style={{ "--h": h } as CSSProperties}><span className="sr">{d.inside.kit.loading}</span></div>; };
/** A sentence that must be read: advice, a limit, a mistake. */
export const Note = ({ tone = "plain", icon: I, children }: { tone?: "plain" | "good" | "warn" | "bad" | "info"; icon?: LucideIcon; children: ReactNode }) => <div className={s.note} data-tone={tone}>{I && <I size={19} strokeWidth={2} aria-hidden="true" />}<div>{children}</div></div>;
/** Facts in pairs. */
export const Facts = ({ rows }: { rows: [ReactNode, ReactNode][] }) => <dl className={s.facts}>{rows.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;

// ---- the note that slips in after something happened, with a way back
interface Said { id: number; text: string; undo?: () => void }
const useSaid = create<{ now: Said | null }>(() => ({ now: null }));
export const say = (text: string, undo?: () => void) => useSaid.setState({ now: { id: Date.now(), text, undo } });
export function Toast() {
  const now = useSaid((x) => x.now);
  const { d } = useI18n();
  useEffect(() => { if (!now) return; const t = setTimeout(() => useSaid.setState({ now: null }), now.undo ? 7000 : 4000); return () => clearTimeout(t); }, [now]);
  return <div className={s.toasts} role="status" aria-live="polite"><AnimatePresence>{now && <motion.div key={now.id} initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }} transition={{ type: "spring", stiffness: 480, damping: 36 }}><Check size={18} strokeWidth={2.6} aria-hidden="true" /><span>{now.text}</span>{now.undo && <button type="button" onClick={() => { now.undo!(); useSaid.setState({ now: null }); }}>{d.inside.kit.undo}</button>}</motion.div>}</AnimatePresence></div>;
}
