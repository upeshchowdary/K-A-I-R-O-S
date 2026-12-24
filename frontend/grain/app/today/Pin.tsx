"use client";
/** What was measured in the field, said on the field itself. Only for the job that needs it, and only once the farmer has measured it. */
import type { Observation } from "@/lib/demo/types"; import type { Job } from "../data"; import { useToday } from "../now"; import { placeOn } from "../stage/FieldStage"; import { agoWords } from "../words"; import type { Frame } from "./sky"; import s from "./today.module.css";
export function Pin({ f, job, notes, focus }: { f: Frame; job: Job; notes: Observation[]; focus: number }) {
  const today = useToday(); const w = notes.find((n) => /water depth/i.test(n.type.en)); if (job.id !== "tsk-drain" || !w) return null; const p = placeOn("wide", .60, .574, f.w, f.h, f.horizon / f.h, focus);
  return <p className={s.pin} style={{ left: p.x, top: p.y }}><i /><span><b>Water {w.value} cm</b> measured {agoWords(w.date, today)}</span></p>;
}
