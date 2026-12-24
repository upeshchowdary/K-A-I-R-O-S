"use client";
/** The card for one tapped place: its name, three facts, two things to do. */
import NumberFlow from "@number-flow/react";
import { motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { useI18n } from "@/lib/i18n";
import { Icon } from "../Icon";
import { Pill } from "../ui";
import { fill } from "../words";
import type { Facts, Point } from "./data";
import { Sign } from "./icons";
import s from "./spot.module.css";

const n = (x: number) => (x < 10 ? Math.round(x * 10) / 10 : Math.round(x)).toString();

export function Spot({ at, facts, saved, phone, box, onSave, onClose }: { at: Point; facts: Facts; saved: boolean; phone: boolean; box: Ref<HTMLElement>; onSave: () => void; onClose: () => void }) {
  const t = useI18n().d.inside.maps;
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const shut = useRef<HTMLButtonElement>(null);
  useEffect(() => { shut.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (!copied) return; const x = setTimeout(() => setCopied(null), 2200); return () => clearTimeout(x); }, [copied]);
  const copy = () => navigator.clipboard.writeText(`${at[1].toFixed(6)}, ${at[0].toFixed(6)}`).then(() => setCopied("yes"), () => setCopied("no"));
  const away = phone ? { y: "110%" } : { x: 48, opacity: 0, scale: 0.98 };
  const sky = facts.wind === null ? null : fill(facts.rain ? t.rain : t.dry, { n: Math.round(facts.wind) });

  return (
    <motion.section ref={box} className={s.spot} aria-label={t.spot} initial={away} animate={{ x: 0, y: 0, opacity: 1, scale: 1 }} exit={{ ...away, transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }} transition={{ type: "spring", stiffness: 300, damping: 32 }} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <button ref={shut} type="button" className={s.close} aria-label={t.close} onClick={onClose}><Sign name="close" /></button>
      <header>
        <h2><Late busy={facts.busy.name} wide="9rem">{facts.name ?? t.noName}</Late></h2>
        {facts.area && !facts.busy.name && <p>{facts.area}</p>}
      </header>
      <div className={s.air}>
        <p className={s.temp}><Late busy={facts.busy.weather && facts.temp === null} wide="5rem">{facts.temp === null ? <span className={s.none}>{t.missing}</span> : <NumberFlow value={Math.round(facts.temp)} suffix="°" />}</Late></p>
        <p>{facts.temp === null ? t.weather : sky ?? t.weather}</p>
      </div>
      <dl>
        <Row name={t.soil} busy={facts.busy.soil} is={facts.soil ?? t.missing} none={!facts.soil} />
        {facts.well
          ? <Row name={t.well} busy={facts.busy.water} is={fill(t.wellDeep, { n: n(facts.well.depth) })} note={fill(t.wellFrom, { km: facts.well.km, month: facts.well.month })} />
          : <Row name={t.height} busy={facts.busy.water} is={facts.height === null ? t.missing : fill(t.heightAt, { n: n(facts.height) })} none={facts.height === null} />}
      </dl>
      <div className={s.acts}>
        <Pill onClick={onSave} data-on={saved || undefined} aria-pressed={saved}>{saved && <Icon name="check" size={19} />}{saved ? t.saved : t.save}</Pill>
        <Pill quiet onClick={copy}><span aria-live="polite">{copied === "yes" ? t.copied : copied === "no" ? t.copyFail : t.copy}</span></Pill>
      </div>
    </motion.section>
  );
}

/** A pale bar holds the place of words that are still on their way. */
const Late = ({ busy, wide, children }: { busy: boolean; wide: string; children: ReactNode }) => (busy ? <i className={s.late} style={{ width: wide }} aria-hidden="true" /> : <span className={s.come}>{children}</span>);
const Row = ({ name, is, note, busy, none }: { name: string; is: string; note?: string; busy: boolean; none?: boolean }) => <div><dt>{name}</dt><dd className={none ? s.none : undefined}><Late busy={busy} wide="6.5rem">{is}</Late>{note && !busy && <small>{note}</small>}</dd></div>;
