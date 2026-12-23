"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { notFound, useParams } from "next/navigation";
import { useState } from "react";
import { ArrowRight, ArrowUpRight, Bell, CheckCheck, ClipboardCheck, Landmark, LineChart, Map as MapIcon, ShieldCheck, Wallet, type LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useI18n } from "@/lib/i18n";
import { useDemo, useHydrated, type MotionPref, type QualityPref } from "@/lib/store";
import { FEATURE_GROUPS, FEATURE_ENTRY, ROUTE_BY_ID } from "@/lib/route-map";
import { lt } from "@/lib/demo/types";
import { formatDateTime } from "@/lib/format";
import { Dialog } from "@/components/ui/Dialog";
import { Notice, SectionHead } from "@/components/ui/primitives";
import { useOsReducedMotion } from "@/components/layout/Prefs";
import { Reveal, TactileButton } from "@/components/ui/MotionPrimitives";
import { usePageControl } from "@/lib/assistant/store";

const SECTIONS = ["home", "notifications", "settings", "help"] as const;
type Section = (typeof SECTIONS)[number];

export default function MorePage() {
  const { section } = useParams<{ section: string }>();
  if (!SECTIONS.includes(section as Section)) notFound();
  const { d } = useI18n();
  const s = section as Section;
  return (
    <>
      <PageHeader title={d.more[s].title} intro={d.more[s].intro} crumbs={s === "home" ? [] : [{ label: d.more.home.title, href: "/app/more/home" }]} />
      <div className="wrap">
        {s === "home" && <Directory />}
        {s === "notifications" && <Notifications />}
        {s === "settings" && <Settings />}
        {s === "help" && <Help />}
      </div>
    </>
  );
}

function Directory() {
  const { d } = useI18n();
  return (
    <div className="dir">
      {(Object.keys(FEATURE_GROUPS) as (keyof typeof FEATURE_GROUPS)[]).map((g) => (
        <section key={g} aria-labelledby={`g-${g}`} className="plot dir-plot">
          <h2 id={`g-${g}`} className="sh-t">{d.features.groups[g]}</h2>
          <ul className="dir-list">
            {FEATURE_GROUPS[g].map((f) => (
              <li key={f}>
                <Link href={ROUTE_BY_ID[FEATURE_ENTRY[f]].path} className="dir-item">
                  <span className="dir-name">{d.features[f].name}</span>
                  <span className="meta">{d.features[f].desc}</span>
                </Link>
              </li>
            ))}
            {g === "observe" && (
              <li><Link href="/app/maps" className="dir-item"><span className="dir-name">{d.features.MAPS.name}</span><span className="meta">{d.features.MAPS.desc}</span></Link></li>
            )}
          </ul>
        </section>
      ))}
      <section aria-labelledby="g-acc" className="dir-acc">
        <h2 id="g-acc" className="sh-t">{d.nav.menuAccount}</h2>
        <ul className="dir-list">
          <li><Link href="/app/system" className="dir-item"><span className="dir-name">System, Consents &amp; Vault</span><span className="meta">{d.routes.system.intro}</span></Link></li>
          {(["notifications", "settings", "help"] as const).map((k) => (
            <li key={k}><Link href={`/app/more/${k}`} className="dir-item"><span className="dir-name">{d.more[k].title}</span><span className="meta">{d.more[k].intro}</span></Link></li>
          ))}
          <li><Link href="/" className="dir-item"><span className="dir-name">{d.nav.backToOverview}</span><span className="meta">{d.routes.overview.intro}</span></Link></li>
        </ul>
      </section>
    </div>
  );
}

function Notifications() {
  const { NOTIFICATIONS } = useCatalog();
  const { d, locale } = useI18n();
  const read = useDemo((s) => s.readNotifications);
  const set = useDemo((s) => s.set);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  usePageControl("notifications", (patch) => {
    if (patch.filter === "all" || patch.filter === "unread") setFilter(patch.filter);
    if (patch.markAllRead === true) set("readNotifications", NOTIFICATIONS.map((n) => n.id));
  });
  const list = NOTIFICATIONS.filter((n) => filter === "all" || !read.includes(n.id));
  return (
    <div className="notif">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between", marginBottom: 14 }}>
        <div role="group" aria-label={d.common.filters} style={{ display: "flex", gap: 8 }}>
          {(["all", "unread"] as const).map((f) => (
            <button key={f} type="button" className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f === "all" ? d.notifications.filterAll : d.notifications.filterUnread}
            </button>
          ))}
        </div>
        <TactileButton variant="quiet" size="sm" onClick={() => set("readNotifications", NOTIFICATIONS.map((n) => n.id))}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><CheckCheck aria-hidden />{d.notifications.markAllRead}</span>
        </TactileButton>
      </div>
      {list.length === 0 ? <Notice tone="ok" title={d.notifications.allRead} /> : (
        <Reveal>
          <ul className="task-list">
            {list.map((n) => {
              const unread = !read.includes(n.id);
              return (
                <li key={n.id} style={{ alignItems: "center" }}>
                  <Bell aria-hidden width={18} style={{ color: unread ? "var(--brand-800)" : "var(--ink-muted)", flex: "none" }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Link className="task-link" href={n.href} onClick={() => set("readNotifications", [...new Set([...read, n.id])])}>{lt(n.title, locale)}</Link>
                    <span className="meta num"> · {formatDateTime(n.date, locale)}{unread ? ` · ${d.notifications.unread}` : ""}</span>
                  </span>
                  {unread && <TactileButton variant="quiet" size="sm" onClick={() => set("readNotifications", [...read, n.id])}>{d.notifications.markRead}</TactileButton>}
                </li>
              );
            })}
          </ul>
        </Reveal>
      )}
    </div>
  );
}

function Settings() {
  const { FARMS, SEASONS } = useCatalog();
  const { d, locale } = useI18n();
  const hydrated = useHydrated();
  const st = useDemo();
  const os = useOsReducedMotion();
  const [saved, setSaved] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  usePageControl("settings", (patch) => {
    if (
      typeof patch.fontSize === "string" ||
      typeof patch.motion === "string" ||
      typeof patch.quality === "string" ||
      typeof patch.farmId === "string" ||
      typeof patch.seasonId === "string" ||
      typeof patch.locale === "string"
    ) {
      setSaved(true);
    }
  });
  const seasons = SEASONS.filter((x) => x.farmId === st.farmId);
  if (!hydrated) return <p className="meta">{d.common.loading}</p>;
  const radio = <T extends string>(name: string, value: T | null, opts: [T, string][], onChange: (v: T) => void) => (
    <div role="radiogroup" aria-labelledby={`${name}-l`} className="seg">
      {opts.map(([v, l]) => (
        <label key={v} className="seg-opt"><input type="radio" name={name} checked={value === v} onChange={() => { onChange(v); setSaved(false); }} /><span>{l}</span></label>
      ))}
    </div>
  );
  return (
    <form className="settings" onSubmit={(e) => { e.preventDefault(); setSaved(true); }}>
      <Reveal>
        <section id="farm" className="surface surface-pad">
          <SectionHead title={d.settings.farmSeason} />
          <div className="form-grid">
            <label className="fld"><span className="label">{d.settings.farm}</span>
              <select className="select" value={st.farmId} onChange={(e) => { const f = e.target.value; st.set("farmId", f); st.set("seasonId", SEASONS.find((x) => x.farmId === f)?.id ?? ""); }}>
                {FARMS.map((f) => <option key={f.id} value={f.id}>{lt(f.name, locale)}</option>)}
              </select>
            </label>
            <label className="fld"><span className="label">{d.settings.season}</span>
              <select className="select" value={st.seasonId} onChange={(e) => st.set("seasonId", e.target.value)} disabled={!seasons.length}>
                {seasons.length ? seasons.map((x) => <option key={x.id} value={x.id}>{lt(x.name, locale)}</option>) : <option>{d.common.notRecorded}</option>}
              </select>
            </label>
          </div>
          <p className="meta" style={{ marginBottom: 0 }}>{d.settings.statesBody}</p>
        </section>
      </Reveal>

      <Reveal delay={0.04}>
        <section className="surface surface-pad">
          <SectionHead title="Display & motion" />
          <div className="stack">
            <div><p id="font-l" className="label">{d.prefs.textSize}</p>{radio("font", st.fontSize, [["normal", d.prefs.textNormal], ["large", d.prefs.textLarge]], (v) => st.set("fontSize", v))}</div>
            <div>
              <p id="motion-l" className="label">{d.prefs.motion}</p>
              {radio<MotionPref>("motion", st.motion ?? (os ? "reduced" : "full"), [["full", d.prefs.motionFull], ["reduced", d.prefs.motionReduced], ["off", d.prefs.motionOff]], (v) => st.set("motion", v))}
              <p className="meta">{d.settings.motionHelp}{os ? ` ${d.prefs.osReducedNote}` : ""}</p>
            </div>
            <div>
              <p id="quality-l" className="label">{d.prefs.quality}</p>
              {radio<QualityPref>("quality", st.quality, [["auto", d.prefs.qualityAuto], ["light", d.prefs.qualityLight], ["high", d.prefs.qualityHigh]], (v) => st.set("quality", v))}
              <p className="meta">{d.settings.qualityHelp}</p>
            </div>
          </div>
        </section>
      </Reveal>

      <Reveal delay={0.07}>
        <section className="surface surface-pad">
          <SectionHead title={d.settings.privacy} />
          <label className="check"><input type="checkbox" checked={st.consent.anonymisedOutcomes} onChange={(e) => st.set("consent", { ...st.consent, anonymisedOutcomes: e.target.checked })} /><span>{d.settings.consentOutcomes}</span></label>
          <label className="check"><input type="checkbox" checked={st.consent.groupBuying} onChange={(e) => st.set("consent", { ...st.consent, groupBuying: e.target.checked })} /><span>{d.settings.consentGroups}</span></label>
          <p className="meta">{d.settings.consentNote}</p>
        </section>
      </Reveal>

      <div className="form-actions">
        <TactileButton type="submit" variant="primary" tactical>{d.settings.savePrefs}</TactileButton>
        {saved && <p role="status" className="meta" style={{ margin: 0 }}>{d.settings.saved}</p>}
      </div>

      <Reveal delay={0.09}>
        <section className="surface surface-pad focal-soft stack" style={{ gap: 12 }}>
          <SectionHead
            title="System, Consents & Vault"
            sub={d.routes.system.intro}
          />
          <div>
            <TactileButton href="/app/system" variant="secondary" tactical>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <ShieldCheck aria-hidden width={17} />
                Open System, Consents &amp; Vault
                <ArrowRight aria-hidden width={16} />
              </span>
            </TactileButton>
          </div>
        </section>
      </Reveal>

      <Reveal delay={0.11}>
        <section className="surface surface-pad">
          <SectionHead title={d.settings.demoData} />
          <p className="meta">{d.settings.resetBody}</p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
            <TactileButton variant="secondary" onClick={() => setResetOpen(true)}>{d.settings.resetDemo}</TactileButton>
            <Link className="link" href="/about">{d.settings.aboutLink}</Link>
          </div>
          {resetDone && <p role="status" className="meta">{d.settings.resetDone}</p>}
        </section>
      </Reveal>

      <Dialog open={resetOpen} onOpenChange={setResetOpen} size="sm" title={d.settings.resetTitle} description={d.settings.resetBody}
        footer={<>
          <TactileButton variant="secondary" onClick={() => setResetOpen(false)}>{d.common.cancel}</TactileButton>
          <TactileButton variant="danger" tactical onClick={() => { st.reset(); setResetOpen(false); setResetDone(true); }}>{d.settings.resetConfirm}</TactileButton>
        </>} />
    </form>
  );
}

function Help() {
  const { d } = useI18n();
  const where: [keyof typeof d.features, string, LucideIcon][] = [
    ["F04", "/app/markets", LineChart], ["F07", "/app/money", Wallet], ["F03", "/app/inputs/check", ShieldCheck],
    ["F11", "/app/schemes", Landmark], ["MAPS", "/app/maps", MapIcon], ["F10", "/app/actions", ClipboardCheck],
  ];
  return (
    <div className="help">
      <section className="help-how" aria-labelledby="help-how">
        <h2 id="help-how" className="sh-t">{d.help.howTitle}</h2>
        <ol className="help-steps">{[d.help.how1, d.help.how2, d.help.how3].map((x, i) => <li key={i}><span className="num" aria-hidden>{String(i + 1).padStart(2, "0")}</span><p>{x}</p></li>)}</ol>
        <Link className="plot-go" href="/about">{d.settings.aboutLink}<ArrowUpRight aria-hidden /></Link>
      </section>
      <section aria-labelledby="help-find">
        <h2 id="help-find" className="sh-t">{d.help.findTitle}</h2>
        <ul className="help-where">
          {where.map(([f, h, Icon]) => {
            const feat = d.features[f] as { name: string; desc: string };
            return (
              <li key={h}>
                <Link href={h} className="help-row">
                  <span className="help-ico" aria-hidden><Icon /></span>
                  <span className="help-txt"><b>{feat.name}</b><span className="meta">{feat.desc}</span></span>
                  <ArrowRight aria-hidden className="help-go" />
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="help-contact"><h3>{d.help.contactTitle}</h3><p className="meta">{d.help.contactBody}</p></div>
      </section>
    </div>
  );
}
