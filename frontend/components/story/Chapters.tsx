"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Check, Languages, Map as MapIcon, Mic } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { StoryText } from "@/lib/i18n/story";
import { useCatalog, useMargin, useReportingSeason } from "@/lib/data";
import { lt } from "@/lib/demo/types";
import { formatMoney, formatNumber, type Paise } from "@/lib/format";
import { FEATURE_GROUPS, FEATURE_ENTRY, ROUTE_BY_ID } from "@/lib/route-map";
import { Waterfall } from "@/components/data/charts";
import { STAGE_FILL, ndviColor } from "@/components/data/FieldMap";
import { SyntheticDoc } from "@/components/features/inputs";
import { Plate } from "./Plate";

/* ------------------------------------------------------------------ helpers */
export function ChapterHead({ n, eyebrow, title, id }: { n: number; eyebrow?: string; title: string; id: string }) {
  return (
    <header className="ch-head reveal">
      <p className="ch-num"><span>{String(n).padStart(2, "0")}</span>{eyebrow && <span className="ch-eyebrow">{eyebrow}</span>}</p>
      <h2 id={id} className="ch-title">{title}</h2>
    </header>
  );
}

/** Hand-drawn contour stroke that links chapters (becomes chart baselines / boundaries). */
export function Contour({ className, flip }: { className?: string; flip?: boolean }) {
  return (
    <svg className={`contour ${className ?? ""}`} viewBox="0 0 1200 60" preserveAspectRatio="none" aria-hidden style={flip ? { transform: "scaleY(-1)" } : undefined}>
      <path pathLength={1} d="M0,38 C120,30 210,48 330,40 C470,30 560,14 700,22 C820,29 900,46 1030,40 C1100,37 1160,30 1200,32" />
      <path className="contour-2" pathLength={1} d="M0,48 C150,42 260,56 380,50 C520,42 600,30 720,34 C850,38 950,52 1200,44" />
    </svg>
  );
}

/* ------------------------------------------------------------------ ch3 field trace (aligned to aerial render) */
/** Blender ortho camera: centre (y=95 m east, x=0 north), 230 m across 3840 px, screen up = −x (south). */
const toPx = (x: number, y: number): [number, number] => [1920 + ((y - 95) / 230) * 3840, 1080 + (x / 230) * 3840];

export function FieldTrace({ layer, t }: { layer: number; t: StoryText }) {
  const { locale } = useI18n();
  const { FIELD_GEOMETRY, CONTEXT_PLOTS, FIELDS, INDICES } = useCatalog();
  const ring = (r: readonly (readonly number[])[]) => r.map((p) => toPx(p[0]!, p[1]!).map((v) => v.toFixed(1)).join(",")).join(" ");
  const ids = Object.keys(FIELD_GEOMETRY) as (keyof typeof FIELD_GEOMETRY)[];
  return (
    <svg className="trace" viewBox="0 0 3840 2160" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <pattern id="tr-hatch" width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="26" height="26" fill="rgba(238,241,237,.8)" /><line x1="0" y1="0" x2="0" y2="26" stroke="#6f7c72" strokeWidth="7" /></pattern>
      </defs>
      <g className="trace-ctx">{CONTEXT_PLOTS.map((p) => <polygon key={p.id} points={ring(p.localRing)} pathLength={1} />)}</g>
      {ids.map((id) => {
        const f = FIELDS.find((x) => x.id === id);
        const g = FIELD_GEOMETRY[id];
        const ix = INDICES.filter((i) => i.fieldId === id && i.index === "NDVI").sort((a, b) => a.date.localeCompare(b.date)).at(-1);
        const fill = layer === 1 ? (f ? STAGE_FILL[f.stage] : "none") : layer === 2 ? (ix && ix.value !== null ? ndviColor(ix.value) : "url(#tr-hatch)") : "rgba(255,255,255,0.08)";
        const [cx, cy] = g.localRing.reduce(([sx, sy], p) => { const [px, py] = toPx(p[0]!, p[1]!); return [sx + px / 4, sy + py / 4]; }, [0, 0]);
        return (
          <g key={id} className="trace-field">
            <polygon points={ring(g.localRing)} pathLength={1} style={{ fill, fillOpacity: layer === 0 ? 1 : 0.82 }} />
            <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle">{f ? lt(f.name, locale) : id}{layer === 2 ? ` · ${ix && ix.value !== null ? ix.value.toFixed(2) : t.c3.noValue}` : ""}</text>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------------ ch4 decide (live harvest options + forecast) */
export function DecidePreview({ t }: { t: StoryText }) {
  const { locale, d } = useI18n();
  const { HARVEST_OPTIONS, netProceeds, forecast, priceSeries, lastReported, MARKET_DEFAULTS, MARKETS } = useCatalog();
  const rows = useMemo(() => HARVEST_OPTIONS.map((o, i) => ({ o, letter: String.fromCharCode(65 + i), ...netProceeds(o) })), [HARVEST_OPTIONS, netProceeds]);
  const feasible = rows.filter((r) => r.o.feasible);
  const best = feasible.reduce((a, b) => (b.net > a.net ? b : a), feasible[0]!);
  const topGross = feasible.reduce((a, b) => (b.gross > a.gross ? b : a), feasible[0]!);
  const pair = best.o.id === topGross.o.id ? feasible.slice(0, 2) : [topGross, best];
  const [sel, setSel] = useState(1);
  const max = Math.max(...pair.map((r) => r.gross));
  const mk = MARKETS.find((m) => m.id === MARKET_DEFAULTS.marketId)!;
  const fc = forecast(mk.id).points.slice(0, 7);
  const last = lastReported(priceSeries(mk.id));
  return (
    <div className="decide">
      <div role="radiogroup" aria-label={t.c4.option} className="decide-toggle">
        {pair.map((r, i) => (
          <label key={r.o.id} className="decide-opt" data-on={sel === i || undefined}>
            <input type="radio" name="decide" className="sr-only" checked={sel === i} onChange={() => setSel(i)} />
            <span className="opt-letter">{r.letter}</span> {lt(r.o.label, locale)}
          </label>
        ))}
      </div>
      <div className="decide-bars">
        {pair.map((r, i) => (
          <div key={r.o.id} className="decide-row" data-on={sel === i || undefined}>
            <p className="decide-k">{t.c4.option} {r.letter}{r.o.id === best.o.id && <span className="pill-ok"><Check aria-hidden width={14} />{t.c4.best}</span>}</p>
            <div className="bar-track" aria-hidden><span className="bar-gross" style={{ width: `${(r.gross / max) * 100}%` }} /><span className="bar-net" style={{ width: `${(r.net / max) * 100}%` }} /></div>
            <dl className="decide-dl"><dt>{t.c4.gross}</dt><dd className="num">{formatMoney(r.gross, locale)}</dd><dt>{t.c4.net}</dt><dd className="num strong">{formatMoney(r.net, locale)}</dd></dl>
          </div>
        ))}
        <p className="decide-lesson">{t.c4.lesson}</p>
      </div>
      <div className="decide-market">
        <p className="label">{lt(mk.name, locale)} · {MARKET_DEFAULTS.variety}</p>
        <dl className="decide-dl"><dt>{d.status.observed}</dt><dd className="num">{formatMoney(last?.modal, locale)} <span className="unit">{t.c4.perQ}</span></dd>
          <dt>{t.c4.forecast}</dt><dd className="num fc">{formatMoney(Math.min(...fc.map((p) => p.p10)) as Paise, locale)} – {formatMoney(Math.max(...fc.map((p) => p.p90)) as Paise, locale)}</dd></dl>
        <p className="meta">{t.c4.sampleNote}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ ch5 antigravity specimens + unit price */
export function SpendPreview({ t }: { t: StoryText }) {
  const { locale } = useI18n();
  const { SAMPLE_DOCS, QUOTES, deliveredPerKg, DEMO_ASOF } = useCatalog();
  const doc = SAMPLE_DOCS.find((x) => x.kind === "receipt")!;
  const now = new Date(DEMO_ASOF);
  const q = QUOTES.filter((x) => x.productId === doc.productId && x.comparable && new Date(x.validTo) > now).sort((a, b) => a.packG * a.packs - b.packG * b.packs);
  const small = q[0], large = q[q.length - 1];
  return (
    <div className="spend">
      <div className="specimens" aria-hidden>
        <div className="float float-a"><SyntheticDoc doc={doc} /></div><span className="shadow shadow-a" />
        <svg className="float float-b leaf" viewBox="0 0 120 220"><path d="M60 6 C112 60 108 150 60 214 C12 150 8 60 60 6Z" /><path className="vein" d="M60 18 L60 206 M60 70 L88 52 M60 104 L92 84 M60 140 L88 122 M60 70 L32 52 M60 104 L28 84 M60 140 L32 122" /></svg><span className="shadow shadow-b" />
        <svg className="float float-c seed" viewBox="0 0 80 120"><ellipse cx="40" cy="60" rx="22" ry="48" /><path className="vein" d="M40 14 C46 50 46 74 40 108" /></svg><span className="shadow shadow-c" />
      </div>
      {small && large && small.id !== large.id && (
        <dl className="unit-compare reveal">
          <div><dt>{t.c5.smaller} · {formatNumber(small.packG * small.packs / 1000, locale, 2)} kg</dt><dd className="num">{formatMoney(deliveredPerKg(small), locale)}<span className="unit"> / kg</span></dd><dd className="meta">{formatMoney(small.price, locale)} + {formatMoney(small.delivery, locale)}</dd></div>
          <div><dt>{t.c5.larger} · {formatNumber(large.packG * large.packs / 1000, locale, 2)} kg</dt><dd className="num">{formatMoney(deliveredPerKg(large), locale)}<span className="unit"> / kg</span></dd><dd className="meta">{formatMoney(large.price, locale)} + {formatMoney(large.delivery, locale)}</dd></div>
          <p className="unit-point">{t.c5.point}</p>
        </dl>
      )}
      <svg className="group-nodes reveal" viewBox="0 0 360 120" aria-label={t.c5.groupLabel} role="img">
        {[[30, 30], [60, 95], [110, 20], [150, 100], [200, 40]].map(([x, y], i) => <circle key={i} className={`gn gn-${i}`} cx={x} cy={y} r={9} />)}
        <circle className="gn-hub" cx={300} cy={60} r={22} />
        {[[30, 30], [60, 95], [110, 20], [150, 100], [200, 40]].map(([x, y], i) => <path key={`l${i}`} className="gn-link" pathLength={1} d={`M${x},${y} C${(x! + 300) / 2},${y} ${(x! + 300) / 2},60 278,60`} />)}
      </svg>
    </div>
  );
}

/* ------------------------------------------------------------------ ch6 knowledge (multilingual + confirmation + scheme) */
export function KnowPreview({ t }: { t: StoryText }) {
  const { locale } = useI18n();
  const season = useReportingSeason();
  const m = useMargin(season).data!;
  const [lang, setLang] = useState<"te" | "hi" | "en">(locale === "en" ? "te" : locale);
  const names = { te: "తెలుగు", hi: "हिन्दी", en: "English" } as const;
  return (
    <div className="know">
      <div className="chat reveal">
        <div role="radiogroup" aria-label={t.c6.sample} className="chat-langs"><Languages aria-hidden width={18} />
          {(["te", "hi", "en"] as const).map((l) => <label key={l} className="chip" aria-checked={lang === l}><input className="sr-only" type="radio" name="kl" checked={lang === l} onChange={() => setLang(l)} />{names[l]}</label>)}
        </div>
        <p className="bubble bubble-q" lang={lang}><Mic aria-hidden width={16} /> {t.c6.q[lang]}</p>
        <svg className="wave" viewBox="0 0 240 36" aria-hidden>{Array.from({ length: 30 }, (_, i) => <rect key={i} x={i * 8} y={18 - (6 + ((i * 37) % 13))} width="4" height={2 * (6 + ((i * 37) % 13))} rx="2" />)}</svg>
        <div className="bubble bubble-a">
          <p className="num big">{formatMoney(m.net, locale)}</p>
          <p className="meta">{t.c6.confirm} · {t.c6.notLive}</p>
        </div>
      </div>
      <div className="scheme reveal">
        <p className="label">{t.c6.schemeTitle}</p>
        <ul>{t.c6.facts.map(([k, v], i) => <li key={k} data-state={i === 0 ? "ok" : i === 1 ? "missing" : "unknown"}><span>{k}</span><b>{v}</b></li>)}</ul>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ ch7 actions (interactive, never auto-executed by scroll) */
export function ActionsPreview({ t }: { t: StoryText }) {
  const [step, setStep] = useState(0);
  return (
    <div className="acts reveal">
      <ol className="acts-line">
        {t.c7.steps.map(([title, body], i) => (
          <li key={title} data-state={i < step ? "done" : i === step ? "current" : "todo"} aria-current={i === step ? "step" : undefined}>
            <span className="acts-dot">{i < step ? <Check aria-hidden width={16} /> : i + 1}</span>
            <span className="acts-t">{title}</span><span className="acts-b">{body}</span>
          </li>
        ))}
      </ol>
      <div className="acts-ctrl">
        {step < t.c7.steps.length - 1 ? <button type="button" className="btn btn-secondary" onClick={() => setStep((s) => s + 1)}>{t.c7.next}<ArrowRight aria-hidden /></button>
          : <button type="button" className="btn btn-quiet" onClick={() => setStep(0)}>{t.c7.reset}</button>}
        <p className="meta" role="status">{t.c7.note}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ ch8 money (live waterfall) */
export function MoneyPreview({ t }: { t: StoryText }) {
  const { d, locale } = useI18n();
  const { ATTRIBUTION, COST_CATEGORIES } = useCatalog();
  const season = useReportingSeason();
  const m = useMargin(season).data!;
  const steps = [{ label: d.money.revenue, value: m.revenue, kind: "start" as const }, ...COST_CATEGORIES.filter((c) => m.costs[c]).map((c) => ({ label: d.money.categories[c], value: m.costs[c], kind: "sub" as const })), { label: d.money.netMargin, value: m.net, kind: "total" as const }];
  const est = ATTRIBUTION.find((a) => a.kind === "estimated");
  return (
    <div className="money-inset">
      <p className="label">{t.c8.chart}</p>
      <figure className="ct" style={{ margin: 0 }}>
        <Waterfall steps={steps} height={250} />
        <figcaption className="sr-only">{steps.map((s) => `${s.label} ${formatMoney(s.value as Paise, locale)}`).join(", ")}</figcaption>
      </figure>
      {est?.range && <p className="est"><span className="est-k">{t.c8.estimate}</span> <span className="num">{formatMoney(est.range[0], locale)} – {formatMoney(est.range[1], locale)}</span></p>}
    </div>
  );
}

/* ------------------------------------------------------------------ ch9 feature index */
export function FeatureIndex({ t }: { t: StoryText }) {
  const { d } = useI18n();
  return (
    <div className="findex">
      {(Object.keys(FEATURE_GROUPS) as (keyof typeof FEATURE_GROUPS)[]).map((g) => (
        <section key={g} aria-labelledby={`fi-${g}`}>
          <h3 id={`fi-${g}`} className="findex-g">{d.features.groups[g]}</h3>
          <ul>
            {FEATURE_GROUPS[g].map((f) => (
              <li key={f}><Link href={ROUTE_BY_ID[FEATURE_ENTRY[f]].path}><span className="findex-n">{d.features[f].name}</span><span className="findex-d">{d.features[f].desc}</span></Link></li>
            ))}
            {g === "observe" && <li><Link href="/app/maps"><span className="findex-n"><MapIcon aria-hidden width={16} /> {t.c9.maps}</span><span className="findex-d">{d.features.MAPS.desc}</span></Link></li>}
          </ul>
        </section>
      ))}
    </div>
  );
}

export { Plate };
