"use client";
import * as RT from "@radix-ui/react-tabs";
import { motion } from "motion/react";
import { useId, useState, type ReactNode } from "react";
import { useMotion } from "@/components/layout/Prefs";

/** Contextual view tabs (2–5 related views). Not navigation — proper tab semantics via Radix.
 *  The white pill slides to the chosen tab (full motion only; otherwise it simply moves). */
export function Tabs({ tabs, value, onValueChange, label }: {
  tabs: { id: string; label: string; content: ReactNode }[]; value?: string; onValueChange?: (v: string) => void; label: string;
}) {
  const uid = useId();
  const [own, setOwn] = useState(tabs[0]?.id);
  const active = value ?? own;
  const full = useMotion() === "full";
  return (
    <RT.Root value={active} onValueChange={(v) => { setOwn(v); onValueChange?.(v); }} className="tabs">
      <RT.List aria-label={label} className="tabs-list">
        {tabs.map((t) => (
          <RT.Trigger key={t.id} value={t.id} className="tabs-trigger">
            {active === t.id && (full
              ? <motion.span layoutId={`tabs-pill-${uid}`} className="tabs-pill" transition={{ type: "spring", stiffness: 460, damping: 36 }} aria-hidden />
              : <span className="tabs-pill" aria-hidden />)}
            <span className="tabs-l">{t.label}</span>
          </RT.Trigger>
        ))}
      </RT.List>
      {tabs.map((t) => <RT.Content key={t.id} value={t.id} className="tabs-panel">{t.content}</RT.Content>)}
    </RT.Root>
  );
}
