"use client";
/** The same conversation, small, over any other page. It opens when an answer opens a page, when a call ends, or from the button in the header. */
import { Maximize2, MessageCircle, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "@/inside/Link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";
import { useAssistant } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";
import { useCall } from "./CallBar";
import s from "./ask.module.css";

/** The talk itself, and all it can do, comes when it is first opened: no page waits for it. */
const PanelTalk = dynamic(() => import("./PanelTalk"), { ssr: false });

export function usePanel() {
  const open = useAssistant((x) => x.drawerOpen), setOpen = useAssistant((x) => x.setDrawerOpen);
  const call = useCall().status !== "off", here = usePathname() === "/app/ask";
  const free = !here && !call; // on a call the bar shows what waits for a yes
  return { show: open && free, free, setOpen };
}

/** In the header, on a computer: opens and closes the talk without leaving the page. */
export function AskButton() {
  const t = useI18n().d.inside.help.ask;
  const { show, free, setOpen } = usePanel();
  if (!free) return null;
  return <button type="button" className={s.askTop} data-tour="chat" aria-expanded={show} title={t.panel} aria-label={t.panel} onClick={() => setOpen(!show)}><MessageCircle size={19} aria-hidden="true" /><span>{t.askShort}</span></button>;
}

export function AskPanel() {
  const { d } = useI18n();
  const t = d.inside.help.ask;
  const { show, free, setOpen } = usePanel();
  const said = useAssistant((x) => x.messages.length > 0), box = useRef<HTMLElement>(null);
  // whoever closes it from the keyboard stands on the button that opens it again, not at the top of the page
  const shut = useCallback(() => {
    const inside = box.current?.contains(document.activeElement); setOpen(false);
    if (inside) requestAnimationFrame(() => [...document.querySelectorAll<HTMLElement>("[data-tour=chat], [data-resume]")].find((x) => x.getClientRects().length)?.focus({ preventScroll: true }));
  }, [setOpen]);
  useEffect(() => {
    if (!show) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) shut(); };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [show, shut]);
  if (!show) return free && said ? <button type="button" className={s.resume} data-resume="" aria-label={t.resume} onClick={() => setOpen(true)}><MessageCircle size={23} aria-hidden="true" /></button> : null;
  return (
    <aside ref={box} className={s.panel} aria-label={t.panel}>
      <header><strong>{t.panel}</strong><Link href="/app/ask" aria-label={t.full} title={t.full}><Maximize2 size={17} aria-hidden="true" /></Link><button type="button" aria-label={t.close} onClick={shut}><X size={19} aria-hidden="true" /></button></header>
      <PanelTalk />
    </aside>
  );
}
