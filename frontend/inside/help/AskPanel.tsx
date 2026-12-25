"use client";
/** The same conversation, small, over any other page. It opens when an answer takes the farmer from Ask to the page it speaks about. */
import { Maximize2, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useAssistant } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";
import { useCall } from "./CallBar";
import { Talk } from "./Talk";
import s from "./ask.module.css";

export function AskPanel() {
  const { d } = useI18n();
  const t = d.inside.help.ask;
  const open = useAssistant((x) => x.drawerOpen), setOpen = useAssistant((x) => x.setDrawerOpen);
  const call = useCall().status !== "off", here = usePathname() === "/app/ask";
  const show = open && !here && !call; // on a call the bar shows what waits for a yes
  useEffect(() => {
    if (!show) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) setOpen(false); };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [show, setOpen]);
  if (!show) return null;
  return (
    <aside className={s.panel} aria-label={t.panel}>
      <header><strong>{t.panel}</strong><Link href="/app/ask" aria-label={t.full} title={t.full}><Maximize2 size={17} aria-hidden="true" /></Link><button type="button" aria-label={t.close} onClick={() => setOpen(false)}><X size={19} aria-hidden="true" /></button></header>
      <Talk compact />
    </aside>
  );
}
