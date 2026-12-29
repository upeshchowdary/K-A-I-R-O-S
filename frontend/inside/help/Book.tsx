"use client";
/** The farm's book on the KAIROS server: the question before anything is sent, the mark that says where the book stands, and the panel that shows both sums side by side. */
import { CloudCheck, CloudOff, CloudUpload, HardDrive, RefreshCw, ShieldCheck, type LucideIcon } from "lucide-react";
import Link from "@/inside/Link";
import { useEffect, useState } from "react";
import { Badge, Button, Note, Panel, say, Switch } from "@/inside/kit";
import { agrees, notNow, sayNo, sayYes, startBook, syncNow, useBookState, useKeptBook, type Phase } from "@/lib/farmbook/store";
import { catalog, useDemo } from "@/grain/app/data";
import { useHydrated } from "@/lib/store";
import { useI18n } from "@/lib/i18n";
import { useIsMine } from "@/lib/mine/who";
import { clock, fill, rupee } from "../words";
import s from "./book.module.css";

const LOOK: Record<Exclude<Phase, "none">, { icon: LucideIcon; tone: "good" | "warn" | "plain" }> = { off: { icon: HardDrive, tone: "plain" }, busy: { icon: CloudUpload, tone: "plain" }, same: { icon: CloudCheck, tone: "good" }, away: { icon: CloudOff, tone: "warn" }, asks: { icon: ShieldCheck, tone: "warn" }, field: { icon: CloudUpload, tone: "warn" } };
const useWords = () => useI18n().d.inside.help.more.book;
/** A record or two that the server read and refused is never called "kept". */
const usePhase = () => { const p = useBookState((x) => x.phase), n = useBookState((x) => x.waiting); return { phase: p, waiting: n, look: p === "none" ? null : p === "same" && n ? LOOK.field : LOOK[p] }; };

/** Runs while the inside of KAIROS is open. Draws nothing. */
export function BookKeeper() {
  const t = useWords(), ready = useHydrated(), mine = useIsMine(); // an account keeps everything itself (Mine.tsx); this older copy is for the demo on the owner's computer
  useEffect(() => (ready && !mine ? startBook((category, sale) => ({ en: (t.names as Record<string, string>)[category] ?? (sale ? t.otherSale : t.otherCost) })) : undefined), [ready, mine, t]);
  return null;
}

/** Where the book stands, in three words. Leads to the panel. */
export function BookMark() {
  const t = useWords(), { phase, waiting, look } = usePhase(), later = useKeptBook((x) => x.later);
  if (!look || phase === "none" || (phase === "off" && !later)) return null;
  return <Link href="/app/more/data#server" className={s.mark} data-tone={look.tone}><look.icon size={16} aria-hidden="true" />{phase === "same" && waiting ? fill(t.someRefused, { n: waiting }) : t.mark[phase]}</Link>;
}

/** Asked once, where it matters. Nothing has been sent before the yes. */
export function BookAsk() {
  const t = useWords(), phase = useBookState((x) => x.phase), later = useKeptBook((x) => x.later), [busy, setBusy] = useState(false);
  if (phase !== "off" || later) return null;
  const yes = async () => { setBusy(true); const ok = await sayYes(); setBusy(false); say(ok ? t.turnedOn : t.failed); };
  return (
    <section className={s.ask} aria-labelledby="book-ask">
      <CloudUpload size={26} aria-hidden="true" />
      <div><h2 id="book-ask">{t.ask}</h2><p>{t.askNote}</p></div>
      <div className={s.two}><Button look="main" disabled={busy} onClick={() => void yes()}>{t.yes}</Button><Button look="plain" onClick={notNow}>{t.later}</Button></div>
    </section>
  );
}

export function BookPanel() {
  const t = useWords(), { phase, waiting, look } = usePhase(), farm = useDemo((x) => x.farmId), kept = useKeptBook((x) => x.farms[farm]), book = useBookState((x) => x.book), [busy, setBusy] = useState(false);
  if (!look || phase === "none") return <Panel id="server" title={t.title} note={t.none}><p className={s.small}>{t.noneNote}</p></Panel>;
  const on = !!kept?.consents;
  const turn = async (want: boolean) => { setBusy(true); const ok = await (want ? sayYes() : sayNo()); setBusy(false); say(ok ? (want ? t.turnedOn : t.turnedOff) : t.failed); };
  const seasons = catalog.SEASONS.filter((x) => x.farmId === farm).map((x) => ({ x, a: agrees(x.id) })).filter((r) => r.a);
  return (
    <Panel id="server" title={t.title} note={t.note} tools={<Badge tone={look.tone}>{phase === "same" && waiting ? fill(t.someRefused, { n: waiting }) : t.mark[phase]}</Badge>}>
      <Switch label={t.on} note={t.what} on={on} set={(v) => { if (!busy) void turn(v); }} />
      {on && phase === "asks" && <Note tone="warn" icon={ShieldCheck}>{t.asksNote}</Note>}
      {on && phase === "away" && <Note tone="warn" icon={CloudOff}>{fill(t.awayNote, { n: waiting })}</Note>}
      {on && phase === "field" && <Note tone="warn" icon={CloudUpload}>{t.fieldNote}</Note>}
      {on && book && seasons.length > 0 && (
        <div className={s.scroll}><table className={s.sums}><thead><tr><th scope="col">{t.season}</th><th scope="col">{t.phone}</th><th scope="col">{t.server}</th></tr></thead>
          <tbody>{seasons.map(({ x, a }) => <tr key={x.id} data-off={a!.phone !== a!.server || undefined}><th scope="row">{x.name.en}<small>{a!.phone === a!.server ? fill(t.equal, { n: a!.entries }) : t.differs}</small></th><td>{rupee(a!.phone / 100)}</td><td>{rupee(a!.server / 100)}</td></tr>)}</tbody></table></div>
      )}
      {on && <div className={s.foot}><p>{kept?.at ? fill(t.at, { time: clock(kept.at) }) : t.never}</p><Button icon={RefreshCw} disabled={phase === "busy"} onClick={() => void syncNow()}>{t.now}</Button></div>}
      <p className={s.small}>{t.stays}</p>
    </Panel>
  );
}
