"use client";
/** Can I trust this number? Every kind of figure on the site, from the surest to the least sure, with its source and its day. */
import { BookOpen, Bot, Camera, CloudSun, ExternalLink, HardDrive, Landmark, RefreshCw, Satellite, ScrollText, Sprout, Store, SunMedium, TrendingUp, Users, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { usePrices } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import { useHours } from "@/inside/desk/data";
import { Badge, Button, ButtonLink, PageHead, Panel, say, Tile, type Tint } from "@/inside/kit";
import { usePageControl } from "@/lib/assistant/store";
import { COLLECTED_ON } from "@/lib/data/knowledge";
import { useSatellite } from "@/lib/data/live";
import { SUPPORT } from "@/lib/demo/support";
import { formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { readOn, SCHEMES } from "@/lib/schemes/engine";
import { useOwnFarm } from "../land/own";
import { clock, dayIst, fill, shortDay } from "../words";
import s from "./sources.module.css";

type Kind = "live" | "checked" | "worked" | "ai" | "sample";
const TINT: Record<Kind, Tint> = { live: "green", checked: "blue", worked: "amber", ai: "amber", sample: "plain" };
/** How sure each kind is, in fifths. The bar beside the heading says it without words. */
const SURE: Record<Kind, number> = { live: 5, checked: 4, worked: 3, ai: 2, sample: 1 };
const OLDEST = SCHEMES.map((x) => readOn(x)).sort()[0]!;

export function Sources() {
  const { d, locale } = useI18n();
  const t = d.inside.help.more.sources, own = useOwnFarm();
  const sky = useSatellite(), hours = useHours(), mandi = usePrices(), now = useNow().getTime();
  const again = () => { hours.reload(); mandi.reload(); sky.reload(); say(t.reading); };
  usePageControl("system", (patch) => { if (patch.probe === true) again(); });
  const newest = mandi.rows.reduce((a, r) => ((r.reportedDay ?? "") > a ? r.reportedDay! : a), "") || mandi.data?.day;
  const scene = sky.data?.scenes.map((x) => x.date).sort().at(-1);
  // a satellite passes every five days: a picture older than that says so
  const old = scene ? Date.parse(dayIst(now)) - Date.parse(scene) > 6 * 86_400_000 : false;
  const state = (x: "loading" | "ready" | "error", late = false) => <Badge tone={x === "error" ? "warn" : x === "loading" || late ? "plain" : "good"}>{t.state[x === "ready" && late ? "old" : x]}</Badge>;

  const row = (icon: LucideIcon, kind: Kind, [name, from]: string[], href: string, at?: ReactNode, badge?: ReactNode, out?: string) => ({ icon, kind, name: name!, from: from!, href, at, badge, out });
  const groups: Record<Kind, ReturnType<typeof row>[]> = {
    live: [
      row(CloudSun, "live", t.weather, "/app/farm/weather", hours.hours[0] && fill(t.weatherAt, { time: clock(hours.hours[0].t) }), state(hours.status)),
      row(TrendingUp, "live", t.mandi, "/app/markets", mandi.data && (mandi.rows.length && newest ? fill(t.mandiAt, { n: mandi.rows.length, day: shortDay(newest) }) : t.mandiNone), state(mandi.status)),
      row(Satellite, "live", t.sky, "/app/maps", scene && fill(t.skyAt, { day: shortDay(scene) }), state(sky.status, old)),
    ],
    checked: [
      row(Landmark, "checked", t.support, "/app/markets/harvest", fill(t.supportAt, { price: formatMoney(SUPPORT.common, locale) }), undefined, SUPPORT.url),
      row(ScrollText, "checked", t.schemes, "/app/schemes", fill(t.schemesAt, { day: shortDay(OLDEST) })),
      row(BookOpen, "checked", t.know, "/app/knowledge", fill(t.knowAt, { day: shortDay(COLLECTED_ON) })),
    ],
    worked: [row(TrendingUp, "worked", t.outlook, "/app/markets"), row(Users, "worked", t.crowd, "/app/markets/supply"), row(SunMedium, "worked", t.work, "/app/farm/weather")],
    ai: [row(Camera, "ai", t.eye, "/app/eye"), row(Bot, "ai", t.ask, "/app/ask")],
    sample: [row(Sprout, "sample", t.farm, "/app/farm"), row(Store, "sample", t.shops, "/app/inputs")],
  };
  return (
    <>
      <PageHead title={t.title} note={t.note}>
        <ButtonLink href="/app/more/data" icon={HardDrive}>{t.mine}</ButtonLink>
        <Button look="main" icon={RefreshCw} onClick={again} disabled={hours.status === "loading" || mandi.status === "loading"}>{t.again}</Button>
      </PageHead>
      <div className={s.grid}>
        {(Object.keys(groups) as Kind[]).filter((k) => k !== "sample" || !own).map((k) => (
          <Panel key={k} id={k} title={t.kinds[k][0]!} tools={<i className={s.sure} data-kind={k} aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <b key={i} data-on={i < SURE[k] || undefined} />)}</i>} note={t.kinds[k][1]} className={s[k]}>
            <ul className={s.rows}>{groups[k].map((r) => (
              <li key={r.name}>
                <Tile icon={r.icon} tint={TINT[k]} />
                <p><a href={r.href}>{r.name}</a><small>{r.from}</small>{r.out && <a className={s.out} href={r.out} target="_blank" rel="noreferrer">{t.open}<ExternalLink size={14} aria-hidden="true" /></a>}</p>
                {(r.at || r.badge) && <span className={s.end}>{r.at && <strong>{r.at}</strong>}{r.badge}</span>}
              </li>))}
            </ul>
          </Panel>
        ))}
      </div>
    </>
  );
}
