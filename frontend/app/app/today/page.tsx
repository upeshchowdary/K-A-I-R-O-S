"use client";
import Link from "next/link";
import { sampleSelection, useCatalog, useFields, useReportingSeason } from "@/lib/data";
import { useEffect } from "react";
import { ArrowUpRight, Camera, LineChart, MessageCircle, ShieldCheck, Wallet } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { LiveWeatherNow } from "@/components/features/LiveWeatherNow";
import { useI18n, fmt } from "@/lib/i18n";
import { useDemo, useHydrated } from "@/lib/store";
import { useSyncExternalStore } from "react";
import { lt } from "@/lib/demo/types";
import { formatDate, formatShort, DEMO_NOW, formatNumber } from "@/lib/format";

let cachedNow: Date | null = null;
/** client clock (refreshed each minute); null on the server so the first paint never mismatches */
const subscribeMinute = (cb: () => void) => { const t = setInterval(() => { cachedNow = new Date(); cb(); }, 60_000); return () => clearInterval(t); };
const clientNow = () => (cachedNow ??= new Date());
const serverNow = () => null;
const formatDayLong = (d: Date) => d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
import { Money, Evidence, Status, EmptyState, SectionHead } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { FieldMap, STAGE_FILL } from "@/components/data/FieldMap";

export default function TodayPage() {
  const { FARMS, TASKS, INDICES, SEASONS, margin, MARKETS, priceSeries, lastReported, forecast, BIDS, MARKET_DEFAULTS, FIELD_GEOMETRY } = useCatalog();
  const fields = useFields().data ?? [];
  const { d } = useI18n();
  const hydrated = useHydrated();
  const farmId = useDemo((s) => s.farmId);
  const set = useDemo((s) => s.set);
  const taskStatus = useDemo((s) => s.taskStatus);
  const ledger = useDemo((s) => s.ledger);
  const reportSeason = useReportingSeason();
  const farm = FARMS.find((f) => f.id === farmId) ?? FARMS[0]!;
  const seasonId = useDemo((s) => s.seasonId);
  const now = useSyncExternalStore(subscribeMinute, clientNow, serverNow);
  const activeSeason = SEASONS.find((x) => x.id === seasonId);
  useEffect(() => { document.title = `${d.routes.today.title} · KAIROS demo`; }, [d]);

  if (hydrated && farm.kind === "empty" && fields.length === 0) {
    return (
      <>
        <PageHeader />
        <div className="wrap">
          <EmptyState
            title={d.today.emptyFarmTitle}
            body={d.today.emptyFarmBody}
            action={
              <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                <TactileButton variant="primary" href="/app/farm/fields?add=1">{d.today.addField}</TactileButton>
                <TactileButton
                  variant="secondary"
                  onClick={() => {
                    const sel = sampleSelection();
                    set("farmId", sel.farmId);
                    set("seasonId", sel.seasonId);
                  }}
                >
                  {d.today.useSampleFarm}
                </TactileButton>
              </div>
            }
          />
        </div>
      </>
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
  const last = lastReported(priceSeries(mk.id));
  const fc = forecast(mk.id).points.slice(0, 7);
  const lo = Math.min(...fc.map((p) => p.p10));
  const hi = Math.max(...fc.map((p) => p.p90));
  const bid = BIDS[mk.id]?.[0];
  const canalIdx = INDICES.filter((i) => fields.some((f) => f.id === i.fieldId) && i.index === "NDVI" && i.value !== null)
    .sort((a, b) => a.date.localeCompare(b.date))
    .at(-1);
  const idxField = fields.find((f) => f.id === canalIdx?.fieldId);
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
  ];

  const greetingFor = (h: number) => (h < 12 ? d.today.greetings.morning : h < 17 ? d.today.greetings.afternoon : d.today.greetings.evening);
  const [greetA, greetB] = greetingFor(now ? Number(now.toLocaleString("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" })) : 9).split("{name}");
  /** keeps "2–3 cm" together: a line never breaks at the dash */
  const nobreak = (text: string) => text.replace(/(\d)–(\d)/g, "$1\u2060–\u2060$2");

  return (
    <>
      <div className="wrap"><header className="td-mast">
        <div className="td-mast-l">
          <p className="stamp">{now ? <>{formatDayLong(now)} <span className="ds-sep" aria-hidden /> </> : null}{lt(farm.name, "en")}{activeSeason && <> <span className="ds-sep" aria-hidden /> {lt(activeSeason.name, "en")}</>}</p>
          <h1 className="td-greet">{greetA}<em>{lt(farm.farmerName, "en")}</em>{greetB}.</h1>
          <p className="ph-intro">{d.routes.today.intro}</p>
        </div>
        <LiveWeatherNow />
      </header></div>

      <p className="wrap stamp td-sample">{fmt(d.today.sampleAsOf, { date: formatDate(DEMO_NOW, "en") })}</p>
      <div className="wrap td-grid">
        {next && nextField ? (
          <section aria-labelledby="next-task" className="focal td-focal">
            <p className="focal-eyebrow">
              {d.today.nextTask} · {fmt(d.today.dueOn, { date: formatDate(next.due, "en") })}
            </p>
            <h2 id="next-task" className="focal-title">{nobreak(lt(next.title, "en"))}</h2>
            <p className="focal-reason">{lt(next.reason, "en")}</p>
            <div className="focal-meta">
              <span className="num">{lt(nextField.name, "en")} · {formatNumber(nextField.areaAcres, "en")} {d.units.acre}</span>
              <Evidence source={next.source} />
            </div>
            <div className="focal-actions">
              <TactileButton variant="primary" href={`/app/farm/tasks#${next.id}`}>{d.today.reviewNextTask}</TactileButton>
              <TactileButton variant="secondary" href={`/app/farm/fields/${nextField.id}`}>{d.today.viewField}</TactileButton>
            </div>
          </section>
        ) : (
          <EmptyState title={d.today.noTasks} />
        )}

        <nav className="td-quick" aria-labelledby="qa-h">
          <h2 id="qa-h" className="stamp">{d.today.quickActions}</h2>
          <ul className="qa-grid">
            {quick.map((q) => (
              <li key={q.href}>
                <Link href={q.href} className="qa">
                  <span className="qa-ico"><q.icon aria-hidden /></span>
                  <span style={{ flex: 1 }}>{q.label}</span>
                  <ArrowUpRight aria-hidden className="qa-go" />
                </Link>
              </li>
            ))}
            <li>
              <Link href="/app/inputs/documents" className="qa">
                <span className="qa-ico"><Camera aria-hidden /></span>
                <span style={{ flex: 1 }}>{d.today.scanReceipt}</span>
                <ArrowUpRight aria-hidden className="qa-go" />
              </Link>
            </li>
          </ul>
        </nav>
      </div>

      <div className="wrap"><div className="td-ledger">
        <section aria-labelledby="money-h">
          <p className="stamp">{lt(kharif.name, "en")}</p>
          <h2 id="money-h" className="sh-t">{d.today.yourMoney}</h2>
          <p className="kpi num"><Money value={m.net} /></p>
          <p className="meta">{d.today.actualNet}</p>
          <p className="meta num">{fmt(d.today.coverage, { verified: m.verifiedShare.verified, total: m.verifiedShare.total })}</p>
          <Link className="link td-more" href="/app/money">{d.today.viewMoney}</Link>
        </section>
        <section aria-labelledby="market-h">
          <p className="stamp">{lt(mk.name, "en")} · {MARKET_DEFAULTS.variety} · {MARKET_DEFAULTS.grade}</p>
          <h2 id="market-h" className="sh-t">{d.today.marketWatch}</h2>
          <p className="kpi num"><Money value={last?.modal} /><span className="kpi-unit"> / {d.units.quintal}</span></p>
          <p className="meta">{d.today.lastObserved} · {last ? formatDate(last.date, "en") : d.common.notRecorded}</p>
          <dl className="mini-dl">
            <dt>{d.today.forecastRange}</dt><dd className="num"><Money value={lo} /> – <Money value={hi} /></dd>
            {bid && <><dt>{d.today.sampleBid}</dt><dd className="num"><Money value={bid.price} /> · {d.common.expires} {formatShort(bid.validTo, "en")}</dd></>}
          </dl>
          <p className="meta">{d.today.notAnOffer}</p>
          <Link className="link td-more" href={`/app/markets/${mk.id}`}>{d.today.viewMarkets}</Link>
        </section>
        <section aria-labelledby="fc-h">
          <p className="stamp">{canalIdx ? `${formatDate(canalIdx.date, "en")} · ${canalIdx.sensor}` : d.common.notRecorded}</p>
          <h2 id="fc-h" className="sh-t">{d.today.fieldCondition}</h2>
          {mappedIds.length > 0 && (
            <FieldMap fills={fills} height={150} showLabels={false} fitFields={mappedIds} ariaLabel={`${lt(farm.name, "en")}: ${fields.length} ${d.today.fields}`} />
          )}
          {canalIdx && (
            <p style={{ margin: "12px 0 4px" }}>{d.today.vegetationProxy}: <b className="num">{canalIdx.value?.toFixed(2)}</b> · {lt(idxField?.name, "en")}</p>
          )}
          {canalIdx && <p className="meta num" style={{ margin: "0 0 8px" }}>{canalIdx.resolutionM} m · {canalIdx.coveragePct}% {d.status.current.toLowerCase()} · {d.today.notDiagnosis}</p>}
          <Link className="link td-more" href="/app/maps?mode=field">{d.today.openMaps}</Link>
        </section>
      </div></div>

      <section className="wrap td-up" aria-labelledby="up-h">
        <SectionHead id="up-h" title={d.today.upcoming} action={<Link className="link" href="/app/farm/tasks">{d.today.seeAllTasks}</Link>} />
        <ul className="task-list">
          {tasks.slice(1, 5).map((t) => {
            const f = fields.find((x) => x.id === t.fieldId)!;
            return (
              <li key={t.id}>
                <span className="task-date num">{formatShort(t.due, "en")}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <Link href={`/app/farm/tasks#${t.id}`} className="task-link">{nobreak(lt(t.title, "en"))}</Link>
                  <span className="meta"> · {lt(f.name, "en")}</span>
                </span>
                {t.priority === "high" && <Status tone="warn">{d.common.priorityHigh}</Status>}
              </li>
            );
          })}
        </ul>
        <p className="meta" style={{ marginTop: 18 }}>{fmt(d.today.dataNote, { date: formatDate(DEMO_NOW, "en") })}</p>
      </section>
    </>
  );
}
