"use client";
/**
 * Schemes data adapter: the only module the scheme pages read from.
 *
 * The rules are the ones in data/schemes (read from official texts on the dates shown). The answers
 * are the farmer's own and stay on this phone. A live backend can later return the same
 * `SchemeResult` from its reviewed rule registry; the pages do not change.
 */
import { useMemo, useSyncExternalStore } from "react";
import { useFields } from "@/lib/data";
import { todayIST } from "@/lib/data/grow";
import { BARE, useDemo } from "@/lib/store";
import { cleanAnswers, type SampleLand } from "@/lib/schemes/facts";
import { evaluate, evaluateAll, questionQueue, schemeById, SOURCES } from "@/lib/schemes/engine";
import type { NextQuestion, SchemeResult } from "@/lib/schemes/engine";
import type { Answers } from "@/lib/schemes/types";
import type { Result, SourceRef } from "@/lib/demo/types";

const READ_ON = Object.values(SOURCES).map((s) => s.readOn).sort();
export const SCHEME_SOURCE: SourceRef = {
  id: "scheme-rules", kind: "official-link",
  name: { en: `Official texts read on ${READ_ON.at(-1)}. No official or expert has checked how we wrote the rules.` },
};

/** today's date in India. Rolls over at midnight on an open page, so a rule that starts tomorrow starts tomorrow. */
export function useTodayIST(): string {
  return useSyncExternalStore(
    (changed) => {
      const timer = window.setInterval(changed, 30_000);
      document.addEventListener("visibilitychange", changed);
      return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", changed); };
    },
    todayIST,
    () => READ_ON.at(-1)!,
  );
}

export interface AnswerSheet {
  answers: Answers;
  /** land on the sample farm, offered as a starting guess and never counted as the farmer's own */
  sample: SampleLand | null;
  save: (patch: Answers) => void;
  clear: () => void;
}
export function useAnswers(): AnswerSheet {
  const st = useDemo();
  const fields = useFields().data;
  const raw = st.schemeFacts._known;
  const answers = useMemo(() => cleanAnswers(raw), [raw]);
  const acres = useMemo(() => Math.round((fields ?? []).reduce((a, f) => a + f.areaAcres, 0) * 100) / 100, [fields]);
  const mine = st.farmId === BARE.farmId; // land marked on the map may be rented: on their own farm the farmer is asked, not guessed at
  const sample = useMemo(() => (acres > 0 && !mine ? { acres } : null), [acres, mine]);
  const write = (next: Answers) => {
    const kept = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as Record<string, string | boolean>;
    st.set("schemeFacts", { ...st.schemeFacts, _known: kept });
  };
  return { answers, sample, save: (patch) => write({ ...answers, ...patch }), clear: () => write({}) };
}

export interface SchemeBoard { results: SchemeResult[]; next: NextQuestion | null; waiting: number }
export function useSchemeBoard(): Result<SchemeBoard> & { sheet: AnswerSheet; today: string } {
  const sheet = useAnswers();
  const today = useTodayIST();
  const { answers, sample } = sheet;
  const data = useMemo(() => {
    const queue = questionQueue(answers, today, sample);
    return { results: evaluateAll(answers, today, sample), next: queue[0] ?? null, waiting: queue.length };
  }, [answers, today, sample]);
  return { status: "ok", demoOnly: true, data, source: SCHEME_SOURCE, asOf: READ_ON[0], sheet, today };
}

export interface SchemeView { result: SchemeResult; queue: NextQuestion[] }
export function useScheme(id: string): Result<SchemeView> & { sheet: AnswerSheet; today: string } {
  const sheet = useAnswers();
  const today = useTodayIST();
  const { answers, sample } = sheet;
  const data = useMemo(() => {
    const s = schemeById(id);
    return s ? { result: evaluate(s, answers, today, sample), queue: questionQueue(answers, today, sample, id) } : null;
  }, [id, answers, today, sample]);
  return { status: data ? "ok" : "empty", demoOnly: true, data, source: SCHEME_SOURCE, asOf: data?.result.readOn, sheet, today };
}
