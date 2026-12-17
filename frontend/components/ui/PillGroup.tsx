"use client";
import { motion } from "motion/react";
import { useId } from "react";
import { useMotion } from "@/components/layout/Prefs";

/** A row of mutually exclusive filter buttons (aria-pressed), drawn like Tabs: a white pill slides to the choice. */
export function PillGroup<T extends string>({ value, options, onChange, label }: {
  value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string;
}) {
  const uid = useId();
  const full = useMotion() === "full";
  return (
    <div className="tabs-list pill-group" role="group" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" className="tabs-trigger" aria-pressed={value === k} data-state={value === k ? "active" : undefined} onClick={() => onChange(k)}>
          {value === k && (full
            ? <motion.span layoutId={`pg-${uid}`} className="tabs-pill" transition={{ type: "spring", stiffness: 460, damping: 36 }} aria-hidden />
            : <span className="tabs-pill" aria-hidden />)}
          <span className="tabs-l">{l}</span>
        </button>
      ))}
    </div>
  );
}
