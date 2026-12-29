"use client";
/** The small chat and a running call on the pages outside the farm: Features, About and the front page. */
import { MotionConfig } from "motion/react";
import { useEffect } from "react";
import { LOOK } from "@/components/layout/Prefs";
import { I18nProvider } from "@/lib/i18n";
import { useDemo } from "@/lib/store";
import { Toast } from "../kit";
import { AskPanel } from "./AskPanel";
import { CallBar } from "./CallBar";
import s from "./ask.module.css";

export default function Along() {
  // the page round the chat reads movement and text size without the store (components/layout/Prefs.tsx); the change is written down a moment after it is told
  useEffect(() => useDemo.subscribe(() => queueMicrotask(() => dispatchEvent(new Event(LOOK)))), []);
  return <I18nProvider initial="en"><MotionConfig reducedMotion="user"><div className={s.along} data-lenis-prevent=""><AskPanel /><CallBar /><Toast /></div></MotionConfig></I18nProvider>;
}
