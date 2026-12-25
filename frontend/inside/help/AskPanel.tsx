"use client";
/** The same conversation, small, over any other page. It opens when an answer opens a page, when a call ends, or from the button in the header. */
import { Maximize2, MessageCircle, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useAssistant } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";
import { useCall } from "./CallBar";
import { Talk, useSend } from "./Talk";
import s from "./ask.module.css";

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
  return <button type="button" className={s.askTop} aria-expanded={show} title={t.panel} aria-label={t.panel} onClick={() => setOpen(!show)}><MessageCircle size={19} aria-hidden="true" /><span>{t.askShort}</span></button>;
}

/** Nothing said yet: three questions to start from. */
function Few() {
  const t = useI18n().d.inside.help.ask;
  const { send } = useSend();
  return <div className={s.few}><p>{t.tryThese}</p>{t.samples.ask.map((x) => <button key={x} type="button" onClick={() => send(x)}>{x}</button>)}</div>;
}

export function AskPanel() {
  const { d } = useI18n();
  const t = d.inside.help.ask;
  const { show, free, setOpen } = usePanel();
  const said = useAssistant((x) => x.messages.length > 0);
  useEffect(() => {
    if (!show) return;
    // the next question can be typed at once; on a phone the keyboard would cover the page that was just opened
    if (innerWidth >= 1024) document.getElementById("ask-small")?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) setOpen(false); };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [show, setOpen]);
  if (!show) return free && said ? <button type="button" className={s.resume} aria-label={t.resume} onClick={() => setOpen(true)}><MessageCircle size={23} aria-hidden="true" /></button> : null;
  return (
    <aside className={s.panel} aria-label={t.panel}>
      <header><strong>{t.panel}</strong><Link href="/app/ask" aria-label={t.full} title={t.full}><Maximize2 size={17} aria-hidden="true" /></Link><button type="button" aria-label={t.close} onClick={() => setOpen(false)}><X size={19} aria-hidden="true" /></button></header>
      <Talk compact empty={<Few />} />
    </aside>
  );
}
