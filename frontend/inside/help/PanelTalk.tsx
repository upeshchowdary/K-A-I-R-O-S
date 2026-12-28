"use client";
/** What the small chat holds. It is a file of its own so that pages load without it (AskPanel.tsx). */
import { useEffect } from "react";
import { useI18n } from "@/lib/i18n";
import { Talk, useSend } from "./Talk";
import s from "./ask.module.css";

/** Nothing said yet: three questions to start from. */
function Few() {
  const t = useI18n().d.inside.help.ask;
  const { send } = useSend();
  return <div className={s.few}><p>{t.tryThese}</p>{t.samples.ask.map((x) => <button key={x} type="button" onClick={() => send(x)}>{x}</button>)}</div>;
}

export default function PanelTalk() {
  // the next question can be typed at once; on a phone the keyboard would cover the page that was just opened
  useEffect(() => { if (innerWidth >= 1024) document.getElementById("ask-small")?.focus({ preventScroll: true }); }, []);
  return <Talk compact empty={<Few />} />;
}
