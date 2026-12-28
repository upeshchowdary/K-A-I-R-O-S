"use client";
/** Parts every page shares: the card, the figure, the pills, the headline that comes into focus. */
import NumberFlow from "@number-flow/react";
import { motion } from "motion/react";
import Link from "@/inside/Link";
import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Icon } from "./Icon";
import s from "./ui.module.css";

/** How the lower half of a page arrives: once, softly, one after another. */
export const rise = (i: number) => ({ initial: { opacity: 0, y: 28 }, animate: { opacity: 1, y: 0 }, transition: { type: "spring" as const, stiffness: 210, damping: 28, delay: 0.12 + i * 0.07 } });

/** A white surface with one subject. With `href` the whole card opens that page. */
export function Card({ id, title, href, className, children, ...rest }: { id: string; title: ReactNode; href?: string; className?: string; children: ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return <section className={`${s.card} ${className ?? ""}`} aria-labelledby={id} {...rest}><h2 id={id}>{href ? <Link href={href}>{title}<Icon name="arrow" size={20} /></Link> : title}</h2>{children}</section>;
}
export const Rupees = ({ value }: { value: number }) => <NumberFlow value={value} locales="en-IN" format={{ style: "currency", currency: "INR", maximumFractionDigits: 0 }} />;
export const Figure = ({ children, unit }: { children: ReactNode; unit?: string }) => <p className={s.figure}>{children}{unit && <small>{unit}</small>}</p>;
export const Sub = ({ children }: { children: ReactNode }) => <p className={s.sub}>{children}</p>;

/** A headline whose words come into focus one after another. Give it a `key` so a new sentence plays again. */
export function Words({ text, className }: { text: string; className?: string }) {
  return <h2 className={`${s.words} ${className ?? ""}`} aria-label={text}>{text.split(" ").map((w, i) => <motion.span key={i} aria-hidden="true" initial={{ opacity: 0, filter: "blur(12px)", y: 14 }} animate={{ opacity: 1, filter: "blur(0px)", y: 0 }} transition={{ duration: 0.6, delay: 0.08 + i * 0.035, ease: [0.22, 1, 0.36, 1] }}>{w}{" "}</motion.span>)}</h2>;
}
/** The one main act on a picture. The ring fills and the tick draws itself before `onDone` runs. */
export function DoneButton({ label, onDone }: { label: string; onDone: () => void }) {
  const [on, set] = useState(false);
  return <button type="button" className={s.solid} data-on={on || undefined} onClick={() => { if (on) return; set(true); setTimeout(onDone, 620); }}><span className={s.ring}><Icon name="check" size={18} /></span>{label}</button>;
}
/** A second act on a picture: real glass. */
export const Glass = ({ className, ...p }: ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" {...p} className={`${s.glass} ${className ?? ""}`} />;
/** A button on white or on the pale ground. `quiet` for everything that is not the main act. */
export const Pill = ({ quiet, className, ...p }: { quiet?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" {...p} data-quiet={quiet || undefined} className={`${s.plain} ${className ?? ""}`} />;
export const PillLink = ({ quiet, href, children }: { quiet?: boolean; href: string; children: ReactNode }) => <Link href={href} data-quiet={quiet || undefined} className={s.plain}>{children}</Link>;
export const hero = s.hero;
export const strip = s.strip;
