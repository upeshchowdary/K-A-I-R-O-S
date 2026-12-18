"use client";
import { useCatalog, useFields } from "@/lib/data";
import { useDemo } from "@/lib/store";
import { useI18n } from "@/lib/i18n";
import { Status } from "@/components/ui/primitives";
import type { Tri } from "@/lib/data";

export type Facts = Record<string, string | number | boolean | undefined>;

/** Known facts = farm record (land area) + facts the farmer supplied locally. Unknown stays undefined (never defaulted). */
export function useFacts(): { facts: Facts; setFact: (k: string, v: boolean | undefined) => void } {
  const fields = useFields().data ?? [];
  const st = useDemo();
  const supplied = (st.schemeFacts._known ?? {}) as Record<string, string | boolean>;
  const land = fields.reduce((a, f) => a + f.areaAcres, 0);
  const facts: Facts = { ...(fields.length ? { landAcres: Math.round(land * 100) / 100, cropNotified: true } : {}), ...supplied };
  const setFact = (k: string, v: boolean | undefined) => {
    const next = { ...supplied } as Record<string, string | boolean>;
    if (v === undefined) delete next[k]; else next[k] = v;
    st.set("schemeFacts", { ...st.schemeFacts, _known: next });
  };
  return { facts, setFact };
}

export function TriStatus({ v }: { v: Tri }) {
  const { d } = useI18n();
  return <Status tone={v === true ? "ok" : v === false ? "bad" : "none"}>{d.schemes.results[String(v) as "true"]}</Status>;
}

export function useSchemeResult(id: string) {
  const { SCHEMES, evalRule } = useCatalog();
  const { facts } = useFacts();
  const s = SCHEMES.find((x) => x.id === id)!;
  const clauses = s.clauses.map((c) => ({ c, v: evalRule(c.rule, facts) }));
  const overall = evalRule({ op: "AND", args: s.clauses.map((c) => c.rule) }, facts);
  const factKeys = [...new Set(s.clauses.flatMap((c) => collect(c.rule)))];
  return { s, clauses, overall, missing: factKeys.filter((k) => facts[k] === undefined), known: factKeys.filter((k) => facts[k] !== undefined), facts };
}
type R = { op: string; fact?: string; args?: R[]; arg?: R };
function collect(r: R): string[] { return r.fact ? [r.fact] : r.args ? r.args.flatMap(collect) : r.arg ? collect(r.arg) : []; }
