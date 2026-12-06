"use client";
import * as RT from "@radix-ui/react-tabs";
import type { ReactNode } from "react";

/** Contextual view tabs (2–5 related views). Not navigation — proper tab semantics via Radix. */
export function Tabs({ tabs, value, onValueChange, label }: {
  tabs: { id: string; label: string; content: ReactNode }[]; value?: string; onValueChange?: (v: string) => void; label: string;
}) {
  return (
    <RT.Root value={value} defaultValue={value ? undefined : tabs[0]?.id} onValueChange={onValueChange} className="tabs">
      <RT.List aria-label={label} className="tabs-list">
        {tabs.map((t) => <RT.Trigger key={t.id} value={t.id} className="tabs-trigger">{t.label}</RT.Trigger>)}
      </RT.List>
      {tabs.map((t) => <RT.Content key={t.id} value={t.id} className="tabs-panel">{t.content}</RT.Content>)}
    </RT.Root>
  );
}
