"use client";
/** Today, in the order a farmer needs it: the work and the weather, then where to sell, then the money, then the crop and the shed. */
import { Download } from "lucide-react";
import { MotionConfig } from "motion/react";
import { useState, type ReactNode } from "react";
import { useMoney } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import { csvCell } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useOwnFarm } from "../land/own";
import { fullDay } from "../words";
import { Days, Look } from "./Ahead";
import { useCash } from "../trade/data";
import { SEASONS, useBooks, type Books, type SeasonId } from "./data";
import { FieldDrawer, FieldTable, useFieldStates } from "./FieldTable";
import { Hero } from "./Hero";
import type { Measure } from "./measure";
import { Bridge, Stock } from "./Money";
import { Tabs } from "./parts";
import { Figures, SeasonChart } from "./Season";
import { Board, Offers, type Unit } from "./Sell";
import { Stage } from "./Stage";
import { Todo } from "./Todo";
import s from "./desk.module.css";

/** One count of cash for the whole app: the one the Money pages keep, with everything paid, owed and put off. */
function withCash(b: Books, c: ReturnType<typeof useCash>): Books {
  const due = c.steps.find((x) => x.kind === "loan-repayment"), have = due ? (due.left - due.paise) / 100 : 0;
  return { ...b, unknownCash: c.unknown, inHand: c.inHand / 100, low: { day: c.low.day, value: c.low.left / 100 }, cash: [{ day: c.today, value: c.inHand / 100, what: [] }, ...c.steps.map((x) => ({ day: x.day, value: x.left / 100, what: [x.what] }))], loan: b.loan && due ? { ...b.loan, have, covered: have >= b.loan.amount } : b.loan };
}

const Part = ({ id, title, children }: { id: string; title: string; children?: ReactNode }) => <div className={s.part}><h2 id={id}>{title}</h2>{children}</div>;

export function Home() {
  const { d } = useI18n();
  const t = d.inside.desk, g = d.inside.stage;
  const now = useNow().getTime();
  const own = useOwnFarm(), money = useMoney();
  // on an own farm the money opens on the season that was written in last
  const latest = own ? money.filter((e) => e.basis === "actual" && SEASONS.some((x) => x.id === e.seasonId)).sort((x, y) => y.date.localeCompare(x.date))[0]?.seasonId as SeasonId | undefined : undefined;
  const main = latest ?? "ssn-kharif-2026", [chosen, setSeason] = useState<SeasonId | null>(null), season = chosen ?? main;
  const [measure, setMeasure] = useState<Measure>("profit");
  const [unit, setUnit] = useState<Unit>("bag");
  const [field, setField] = useState<string | null>(null);
  const cash = useCash();
  const farm = withCash(useBooks(main), cash);
  const b = withCash(useBooks(season), cash);
  const ripe = useFieldStates().find((f) => f.state === "ready" && !f.mown)?.name ?? null;
  const save = () => {
    const rows = [[t.entries.date, t.entries.what, t.entries.type, t.entries.proof, t.entries.amount], ...b.entries.map((e) => [e.day, e.what, e.kind === "sale" ? t.entries.sale : t.costs.parts[e.category] ?? e.category, e.bill ? t.entries.bill : t.entries.told, e.amount /* a number: as text the minus sign would be guarded against formulas */])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" }));
    a.download = `kairos-${SEASONS.find((x) => x.id === season)!.name.replace(/\W+/g, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <MotionConfig reducedMotion="user">
      <div className={s.bar}><div><h1>{t.title}</h1><p>{fullDay(now)}</p></div></div>
      <Stage open={setField} />
      <div className={s.grid}><Todo b={farm} /><Days ripe={ripe} /></div>

      <Part id="part-sell" title={g.parts.sell}><Tabs name={g.units.name} on={unit} set={setUnit} items={[{ id: "bag", label: g.units.bag }, { id: "q", label: g.units.q }]} /></Part>
      <div className={s.grid}><Offers unit={unit} /><Board unit={unit} /></div>

      <Part id="part-money" title={g.parts.money}>
        <div className={s.filters}>
          <label><span>{t.filters.season}</span><select aria-label={t.filters.season} value={season} onChange={(e) => setSeason(e.target.value as SeasonId)}>{SEASONS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <button type="button" className={s.button} aria-label={t.filters.export} onClick={save}><Download size={16} aria-hidden="true" /><span>{t.filters.export}</span></button>
        </div>
      </Part>
      <Hero key={season} b={b} measure={measure} />
      <Figures b={b} on={measure} set={setMeasure} />
      <div className={s.grid}><SeasonChart key={season + measure} b={b} measure={measure} /><Bridge b={b} /></div>

      <Part id="part-crop" title={g.parts.crop} />
      <div className={s.grid}><div className={`${s.w8} ${s.stack}`}><FieldTable open={setField} /><Look /></div><Stock /></div>
      {field && <FieldDrawer id={field} close={() => setField(null)} />}
    </MotionConfig>
  );
}
