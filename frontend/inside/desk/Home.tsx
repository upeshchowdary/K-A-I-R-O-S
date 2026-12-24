"use client";
/** Today as a business page. The figures on top choose what the big chart shows; under it, each panel answers one question a farm asks. */
import { Download } from "lucide-react";
import { MotionConfig } from "motion/react";
import { useState } from "react";
import { useFields } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import { csvCell } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { fill, fullDay } from "../words";
import { SEASONS, useBooks, type SeasonId } from "./data";
import { FieldTable } from "./FieldTable";
import { Air, Prices } from "./Market";
import { Bridge, Entries, Stock } from "./Money";
import { Hero } from "./Hero";
import type { Measure } from "./measure";
import { Figures, SeasonChart } from "./Season";
import { Sell } from "./Sell";
import { Todo } from "./Todo";
import s from "./desk.module.css";

export function Home() {
  const { d } = useI18n();
  const t = d.inside.desk;
  const now = useNow().getTime();
  const fields = useFields();
  const [season, setSeason] = useState<SeasonId>("ssn-kharif-2026");
  const [field, setField] = useState("all");
  const [measure, setMeasure] = useState<Measure>("profit");
  const b = useBooks(season);
  const save = () => {
    const rows = [[t.entries.date, t.entries.what, t.entries.type, t.entries.proof, t.entries.amount], ...b.entries.map((e) => [e.day, e.what, e.kind === "sale" ? t.entries.sale : t.costs.parts[e.category] ?? e.category, e.bill ? t.entries.bill : t.entries.told, String(e.amount)])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" }));
    a.download = `kairos-${SEASONS.find((x) => x.id === season)!.name.replace(/\W+/g, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <MotionConfig reducedMotion="user">
      <div className={s.bar}>
        <div><h1>{t.title}</h1><p>{fullDay(now)}</p></div>
        <div className={s.filters}>
          <label><span>{t.filters.season}</span><select value={season} onChange={(e) => setSeason(e.target.value as SeasonId)}>{SEASONS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label><span>{t.filters.field}</span><select value={field} onChange={(e) => setField(e.target.value)}><option value="all">{t.filters.all}</option>{fields.map((f) => <option key={f.id} value={f.id}>{f.name.en}</option>)}</select></label>
          <button type="button" className={s.button} aria-label={t.filters.export} onClick={save}><Download size={16} aria-hidden="true" /><span>{t.filters.export}</span></button>
        </div>
      </div>
      {field !== "all" && <p className={s.scope} role="status">{fill(t.filters.scope, { field: fields.find((f) => f.id === field)?.name.en.toLowerCase() ?? "" })}<button type="button" onClick={() => setField("all")}>{t.filters.clear}</button></p>}
      <Hero key={season} b={b} measure={measure} />
      <Figures b={b} on={measure} set={setMeasure} />
      <div className={s.grid}>
        <SeasonChart key={season + measure} b={b} measure={measure} />
        <Todo b={b} field={field} />
        <Sell />
        <Air />
        <Bridge b={b} />
        <Prices />
        <FieldTable field={field} />
        <Entries b={b} />
        <Stock />
      </div>
    </MotionConfig>
  );
}
