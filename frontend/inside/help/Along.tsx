"use client";
/** The small chat and a running call on the pages outside the farm: Features, About and the front page. */
import { MotionConfig } from "motion/react";
import { I18nProvider } from "@/lib/i18n";
import { Toast } from "../kit";
import { AskPanel } from "./AskPanel";
import { CallBar } from "./CallBar";
import s from "./ask.module.css";

export default function Along() {
  return <I18nProvider initial="en"><MotionConfig reducedMotion="user"><div className={s.along} data-lenis-prevent=""><AskPanel /><CallBar /><Toast /></div></MotionConfig></I18nProvider>;
}
