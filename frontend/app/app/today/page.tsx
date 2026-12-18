"use client";
import Link from "next/link";
import { sampleSelection, useCatalog, useFields, useReportingSeason } from "@/lib/data";
import { useEffect, useState } from "react";
import { ArrowUpRight, Camera, LineChart, MessageCircle, ShieldCheck, Wallet } from "lucide-react";
import { LiveSky } from "@/components/features/LiveSky";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo, useHydrated } from "@/lib/store";
import { useSyncExternalStore } from "react";
import { lt } from "@/lib/demo/types";
import { formatDate, formatShort, DEMO_NOW, formatNumber, daysBetween } from "@/lib/format";

let cachedNow: Date | null = null;
/** client clock (refreshed each minute); null on the server so the first paint never mismatches */
const subscribeMinute = (cb: () => void) => { const t = setInterval(() => { cachedNow = new Date(); cb(); }, 60_000); return () => clearInterval(t); };
const clientNow = () => (cachedNow ??= new Date());
const serverNow = () => null;
const formatDayLong = (d: Date) => d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
import { Money, Evidence, Status } from "@/components/ui/primitives";
import { RollMoney } from "@/components/ws/Roll";
import { WaterPhoto } from "@/components/ws/WaterPhoto";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { FieldMap, STAGE_FILL } from "@/components/data/FieldMap";
import { TrendSpark } from "@/components/data/TrendSpark";
import { NdviScale, RangeBar, StageTrack, TodayBrief, VerifiedMeter, useReveal } from "@/components/features/TodayParts";

export default function TodayPage() {
  const { FARMS, TASKS, INDICES, SEASONS, margin, marginPath, MARKETS, priceSeries, lastReported, forecast, BIDS, MARKET_DEFAULTS, FIELD_GEOMETRY } = useCatalog();
  const fields = useFields().data ?? [];
  const { d } = useI18n();
  const hydrated = useHydrated();
  const farmId = useDemo((s) => s.farmId);
  const set = useDemo((s) => s.set);
  const taskStatus = useDemo((s) => s.taskStatus);
  const ledger = useDemo((s) => s.ledger);
  const reportSeason = useReportingSeason();
  const farm = FARMS.find((f) => f.id === farmId) ?? FARMS[0]!;
  const now = useSyncExternalStore(subscribeMinute, clientNow, serverNow);
  useEffect(() => { document.title = `${d.routes.today.title} · KAIROS demo`; }, [d]);
  /** the point being read on each trend (null: the latest figure) */
  const [moneyAt, setMoneyAt] = useState<number | null>(null);
  const [priceAt, setPriceAt] = useState<number | null>(null);
  const rowRef = useReveal<HTMLDivElement>();
  const upRef = useReveal<HTMLElement>();

  const photo = (
    <WaterPhoto
      src="/story/v2/seedlings-1600.webp"
      srcSet="/story/v2/seedlings-960.webp 960w, /story/v2/seedlings-1600.webp 1600w, /story/v2/seedlings-2560.webp 2560w"
      sizes="(min-width: 1024px) 68vw, 100vw"
      focusY={0.72}
    />
  );

  if (hydrated && farm.kind === "empty" && fields.length === 0) {
    return (
      <div className="plots">
        <section aria-labelledby="start-h" className="plot td-next td-start">
          {photo}
          <div className="td-next-in">
            <h1 id="start-h" className="td-title">{d.today.emptyFarmTitle}</h1>
            <p className="td-why">{d.today.emptyFarmBody}</p>
            <div className="td-acts">
              <TactileButton variant="primary" size="lg" href="/app/farm/fields?add=1">{d.today.addField}</TactileButton>
              <TactileButton
                variant="secondary"
                size="lg"
                onClick={() => {
                  const sel = sampleSelection();
                  set("farmId", sel.farmId);
                  set("seasonId", sel.seasonId);
                }}
              >
                {d.today.useSampleFarm}
              </TactileButton>
            </div>
          </div>
        </section>
      </div>
    );
  }

  const tasks = TASKS.filter((t) => fields.some((f) => f.id === t.fieldId))
    .map((t) => ({ ...t, status: taskStatus[t.id] ?? t.status }))
    .filter((t) => t.status === "todo")
    .sort((a, b) => (a.priority === "high" ? -1 : 0) - (b.priority === "high" ? -1 : 0) || a.due.localeCompare(b.due));
  const next = tasks[0];
  const nextField = next && fields.find((f) => f.id === next.fieldId);

  const m = margin(ledger, reportSeason, "actual");
  const mk = MARKETS.find((x) => x.id === MARKET_DEFAULTS.marketId) ?? MARKETS[0]!;
  const series = priceSeries(mk.id);
  const last = lastReported(series);
  const recentObs = series.filter((p) => p.status === "reported" && p.modal !== undefined).slice(-14);
  const recent = recentObs.map((p) => p.modal!);
  const pathObs = marginPath(ledger, reportSeason, "actual");
  const path = pathObs.map((p) => p.net);
  const moneyPoint = moneyAt !== null ? pathObs[moneyAt] : undefined;
  const pricePoint = priceAt !== null ? recentObs[priceAt] : undefined;
  const highOpen = tasks.filter((t) => t.priority === "high").length;
  const dueLabel = (iso: string) => {
    const n = daysBetween(DEMO_NOW, iso);
    return n === 0 ? d.today.dueToday : n === 1 ? d.today.dueTomorrow : n < 0 ? fmt(d.today.daysLate, { n: -n }) : fmt(d.today.inDays, { n });
  };
  const dat = nextField?.transplantDate ? daysBetween(nextField.transplantDate, DEMO_NOW) : null;
  const fc = forecast(mk.id).points.slice(0, 7);
  const lo = Math.min(...fc.map((p) => p.p10));
  const hi = Math.max(...fc.map((p) => p.p90));
  const bid = BIDS[mk.id]?.[0];
  const canalIdx = INDICES.filter((i) => fields.some((f) => f.id === i.fieldId) && i.index === "NDVI" && i.value !== null)
    .sort((a, b) => a.date.localeCompare(b.date))
    .at(-1);
  const idxField = fields.find((f) => f.id === canalIdx?.fieldId);
  const ndviPath = INDICES.filter((i) => i.fieldId === canalIdx?.fieldId && i.index === "NDVI" && i.value !== null)
    .sort((a, b) => a.date.localeCompare(b.date)).map((i) => i.value!);
  const mappedIds = fields.filter((f) => f.id in FIELD_GEOMETRY).map((f) => f.id);
  const fills = Object.fromEntries(mappedIds.map((id) => {
    const f = fields.find((x) => x.id === id)!;
    return [id, { fill: STAGE_FILL[f.stage] ?? "#ccc" }];
  }));
  const kharif = SEASONS.find((s) => s.id === reportSeason) ?? SEASONS[0]!;

  const quick = [
    { href: "/app/ask", icon: MessageCircle, label: d.today.askKairos },
    { href: "/app/markets", icon: LineChart, label: d.today.checkPrice },
    { href: "/app/money/entries/new", icon: Wallet, label: d.today.addExpense },
    { href: "/app/inputs/check", icon: ShieldCheck, label: d.today.checkPurchase },
    { href: "/app/inputs/documents", icon: Camera, label: d.today.scanReceipt },
  ];

  const greetingFor = (h: number) => (h < 12 ? d.today.greetings.morning : h < 17 ? d.today.greetings.afternoon : d.today.greetings.evening);
  const [greetA, greetB] = greetingFor(now ? Number(now.toLocaleString("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" })) : 9).split("{name}");
  /** keeps "2–3 cm" together: a line never breaks at the dash */
  const nobreak = (text: string) => text.replace(/(\d)–(\d)/g, "$1\u2060–\u2060$2");

  return (
    <>
      <header className="wrap td-mast">
        <h1 className="td-greet">{greetA}{lt(farm.farmerName, "en")}{greetB}.</h1>
        <p className="td-date">{now ? formatDayLong(now) : null}</p>
        <TodayBrief open={tasks.length} high={highOpen} market={recent.length > 1 ? { name: lt(mk.name, "en"), first: recent[0]!, last: recent.at(-1)!, n: recent.length } : null} />
      </header>

      <div className="plots td-top">
        {next && nextField ? (
          <section aria-labelledby="next-task" className="plot td-next">
            {photo}
            <div className="td-next-in">
              <p className="td-due">{d.today.nextTask}. {fmt(d.today.dueOn, { date: formatDate(next.due, "en") })}</p>
              <h2 id="next-task" className="td-title">{nobreak(lt(next.title, "en"))}</h2>
              <p className="td-why">{lt(next.reason, "en")}</p>
              <div className="td-acts">
                <TactileButton variant="primary" size="lg" href={`/app/farm/tasks#${next.id}`}>{d.today.reviewNextTask}</TactileButton>
                <TactileButton variant="secondary" size="lg" href={`/app/farm/fields/${nextField.id}`}>{d.today.viewField}</TactileButton>
              </div>
              <div className="td-stage">
                <span className="td-stage-t">{dat !== null && dat >= 0 ? fmt(d.today.stageDay, { stage: d.farm.stages[nextField.stage], n: dat }) : d.farm.stages[nextField.stage]}</span>
                <StageTrack stage={nextField.stage} className="fd-track td-track" />
              </div>
              <div className="td-src">
                <span>{lt(nextField.name, "en")}, {formatNumber(nextField.areaAcres, "en")} {d.units.acre}</span>
                <Evidence source={next.source} />
              </div>
            </div>
          </section>
        ) : (
          <section aria-labelledby="next-task" className="plot td-next">
            {photo}
            <div className="td-next-in">
              <h2 id="next-task" className="td-title">{d.today.clearTitle}</h2>
              <p className="td-why">{d.today.noTasks}</p>
              <div className="td-acts">
                <TactileButton variant="primary" size="lg" href="/app/farm/tasks">{d.today.planTask}</TactileButton>
                <TactileButton variant="secondary" size="lg" href="/app/farm/fields">{d.farm.viewFields}</TactileButton>
              </div>
            </div>
          </section>
        )}

        <div className="td-side">
          <div className="plot td-wx td-sky"><LiveSky /></div>
          <nav className="plot td-quick" aria-labelledby="qa-h">
            <h2 id="qa-h" className="sr-only">{d.today.quickActions}</h2>
            <ul className="qa-grid">
              {quick.map((q) => (
                <li key={q.href}>
                  <Link href={q.href} className="qa">
                    <q.icon aria-hidden />
                    <span>{q.label}</span>
                    <ArrowUpRight aria-hidden className="qa-go" />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>

      <div className="plots td-row" ref={rowRef}>
        <section aria-labelledby="money-h" className="plot">
          <h2 id="money-h" className="sh-t">{d.today.yourMoney}</h2>
          {m.verifiedShare.total ? <p className="kpi" data-neg={(moneyPoint ? moneyPoint.net : m.net) < 0 || undefined} aria-live={moneyPoint ? "polite" : undefined}><RollMoney value={moneyPoint ? moneyPoint.net : m.net} /></p> : <p className="kpi kpi-none">{d.common.notRecorded}</p>}
          <p className="plot-lead td-read" data-reading={moneyPoint ? "" : undefined}>{moneyPoint ? fmt(d.today.netOn, { date: formatDate(moneyPoint.date, "en") }) : `${d.today.actualNet}, ${lt(kharif.name, "en")}`}</p>
          {path.length > 1 && <TrendSpark values={path} zero label={`${fmt(d.today.marginTrend, { n: path.length })} ${d.today.scrubHint}`} active={moneyAt} onActive={setMoneyAt} />}
          <VerifiedMeter verified={m.verifiedShare.verified} total={m.verifiedShare.total} label={fmt(d.today.coverage, { verified: m.verifiedShare.verified, total: m.verifiedShare.total })} />
          <p className="meta num">{fmt(d.today.coverage, { verified: m.verifiedShare.verified, total: m.verifiedShare.total })}</p>
          {m.verifiedShare.total > 0 && (
            <dl className="td-flow">
              <div><dt><i data-k="in" />{d.money.revenue}</dt><dd className="num"><Money value={m.revenue} /></dd></div>
              <div><dt><i data-k="out" />{d.money.totalCosts}</dt><dd className="num"><Money value={m.totalCost} /></dd></div>
            </dl>
          )}
          <Link className="plot-go" href="/app/money">{d.today.viewMoney}<ArrowUpRight aria-hidden /></Link>
        </section>
        <section aria-labelledby="market-h" className="plot">
          <h2 id="market-h" className="sh-t">{d.today.marketWatch}</h2>
          <p className="kpi" aria-live={pricePoint ? "polite" : undefined}><RollMoney value={pricePoint ? pricePoint.modal : last?.modal} /><span className="kpi-unit"> per {d.units.quintal}</span></p>
          <p className="plot-lead td-read" data-reading={pricePoint ? "" : undefined}>{pricePoint ? fmt(d.today.priceOn, { date: formatDate(pricePoint.date, "en") }) : `${d.today.lastObserved}, ${last ? formatDate(last.date, "en") : d.common.notRecorded}`}</p>
          {recent.length > 1 && <TrendSpark values={recent} band={fc.map((p) => ({ lo: p.p10, mid: p.p50, hi: p.p90 }))} label={`${fmt(d.today.priceTrend, { n: recent.length, f: fc.length })} ${d.today.scrubHint}`} active={priceAt} onActive={setPriceAt} />}
          <p className="meta">{lt(mk.name, "en")}, {MARKET_DEFAULTS.variety} {MARKET_DEFAULTS.grade}</p>
          {fc.length > 0 && <RangeBar lo={lo} hi={hi} last={last?.modal} bid={bid?.price} label={d.today.forecastRange} lastLabel={d.today.lastMarker} bidLabel={d.today.bidMarker} />}
          {bid && <dl className="mini-dl"><dt>{d.today.sampleBid}</dt><dd className="num"><Money value={bid.price} />, {d.common.expires} {formatShort(bid.validTo, "en")}</dd></dl>}
          <p className="meta">{d.today.notAnOffer}</p>
          <Link className="plot-go" href={`/app/markets/${mk.id}`}>{d.today.viewMarkets}<ArrowUpRight aria-hidden /></Link>
        </section>
        <section aria-labelledby="fc-h" className="plot">
          <h2 id="fc-h" className="sh-t">{d.today.fieldCondition}</h2>
          {mappedIds.length > 0 && (
            <FieldMap fills={fills} height={190} showLabels={false} fitFields={mappedIds} selected={idxField?.id ?? null} ariaLabel={`${lt(farm.name, "en")}: ${fields.length} ${d.today.fields}`} />
          )}
          {canalIdx && (
            <p className="plot-lead">{lt(idxField?.name, "en")}: {d.today.vegetationProxy} <b className="num">{canalIdx.value?.toFixed(2)}</b></p>
          )}
          {canalIdx?.value != null && <NdviScale value={canalIdx.value} />}
          {ndviPath.length > 1 && <TrendSpark values={ndviPath} height={44} label={fmt(d.today.ndviTrend, { n: ndviPath.length })} />}
          {canalIdx && <p className="meta num">{canalIdx.sensor}, {formatDate(canalIdx.date, "en")}. {canalIdx.resolutionM} m, {canalIdx.coveragePct}% {d.status.current.toLowerCase()}. {d.today.notDiagnosis}</p>}
          <Link className="plot-go" href="/app/maps">{d.today.openMaps}<ArrowUpRight aria-hidden /></Link>
        </section>
      </div>

      {tasks.length > 1 && (
        <section className="wrap td-up" aria-labelledby="up-h" ref={upRef}>
          <div className="td-up-h">
            <h2 id="up-h" className="td-h2">{d.today.upcoming}</h2>
            <Link className="td-all" href="/app/farm/tasks">{d.today.seeAllTasks}<ArrowUpRight aria-hidden /></Link>
          </div>
          <ol className="td-rail">
            {tasks.slice(1, 5).map((t) => {
              const f = fields.find((x) => x.id === t.fieldId)!;
              return (
                <li key={t.id}>
                  <Link href={`/app/farm/tasks#${t.id}`} className="td-stop">
                    <span className="td-when"><b className="num">{formatShort(t.due, "en")}</b>{dueLabel(t.due)}</span>
                    <span className="td-what">{nobreak(lt(t.title, "en"))}<small>{lt(f.name, "en")}</small></span>
                    {t.priority === "high" && <Status tone="warn">{d.common.priorityHigh}</Status>}
                  </Link>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      <p className="wrap td-foot meta">{fmt(d.today.sampleAsOf, { date: formatDate(DEMO_NOW, "en") })}. {fmt(d.today.dataNote, { date: formatDate(DEMO_NOW, "en") })}</p>
    </>
  );
}
