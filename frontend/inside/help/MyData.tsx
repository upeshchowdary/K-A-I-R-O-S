"use client";
/** What is kept, what have I allowed, and what leaves this phone? Counted, not promised. */
import { ArrowUpRight, Download, Trash2, UserRoundX } from "lucide-react";
import { useEffect, useState } from "react";
import { useDemo, useHydrated } from "@/grain/app/data";
import { Badge, Button, Ghost, kit, Lined, PageHead, Panel, say, Switch } from "@/inside/kit";
import { useI18n } from "@/lib/i18n";
import { TONE } from "../desk/look";
import { fill } from "../words";
import { account } from "@/lib/i18n/account";
import { useIsMine } from "@/lib/mine/who";
import { BookPanel } from "./Book";
import { MinePanel } from "./Mine";
import { ClearSheet, takeCopy, useKept } from "./Clear";
import { LeaveSheet } from "./Leave";
import s from "./more.module.css";

const DEVICES = ["geolocation", "camera", "microphone"] as const;
type Answer = "granted" | "denied" | "prompt" | "unknown";
/** What the browser itself has been told for this site. Some browsers do not say; then it is "asks first". */
function useDevices() {
  const [all, setAll] = useState<Record<string, Answer>>({});
  useEffect(() => {
    const watched: PermissionStatus[] = []; let on = true;
    for (const name of DEVICES) navigator.permissions?.query({ name: name as PermissionName }).then((p) => { if (!on) return; const put = () => setAll((x) => ({ ...x, [name]: p.state })); put(); p.onchange = put; watched.push(p); }).catch(() => {});
    return () => { on = false; watched.forEach((p) => { p.onchange = null; }); };
  }, []);
  return all;
}

export function MyData() {
  const { d } = useI18n();
  const t = d.inside.help.more.data, share = d.inside.supply.groups.share;
  const ready = useHydrated(), { rows, all, photos } = useKept(), consent = useDemo((x) => x.consent), set = useDemo((x) => x.set), devices = useDevices();
  const [clear, setClear] = useState(false), [leave, setLeave] = useState(false), mine = useIsMine();
  if (!ready) return <><PageHead title={t.titleNone} note={t.note} /><Ghost h="30rem" /></>;
  const most = Math.max(30, ...rows.map((r) => r.n));
  const turn = (on: boolean) => { const old = consent; set("consent", { ...consent, groupBuying: on }); say(on ? share.turnedOn : share.turnedOff, () => set("consent", old)); };
  return (
    <>
      <PageHead title={all === 0 ? t.titleNone : all === 1 ? t.titleOne : fill(t.title, { n: all })} note={t.note}><Button look="main" icon={Download} onClick={() => { void takeCopy().then(() => say(t.downloaded)); }}>{t.download}</Button></PageHead>
      <div className={s.settings}>
        <div className={kit.stack}>
          <Panel id="kept" title={t.kept} note={t.keptNote}>
            <ul className={s.kept}>{rows.map((r) => <li key={r.id}><span>{t.kinds[r.id]}</span><Lined n={most} fills={[{ from: 0, to: r.n, tone: TONE.profit }]} size="s" /><b data-none={r.n === 0 || undefined}>{r.n || t.none}</b></li>)}</ul>
            <p className={s.quiet}>{photos ? fill(t.downloadNote, { n: photos }) : t.downloadNone}</p>
          </Panel>
          <section className={s.last}><p>{t.removeNote}</p><Button look="danger" icon={Trash2} aria-haspopup="dialog" onClick={() => setClear(true)}>{t.remove}</Button></section>
          {mine && <section className={s.last}><p>{account.leave.note}</p><Button look="danger" icon={UserRoundX} aria-haspopup="dialog" onClick={() => setLeave(true)}>{account.leave.go}</Button></section>}
        </div>
        <div className={kit.stack}>
          {mine ? <MinePanel /> : <BookPanel />}
          <Panel id="allowed" title={t.allowed} note={t.allowedNote}>
            <Switch label={share.on} note={`${share.note} ${t.groupNote}`} on={consent.groupBuying} set={turn} />
            <h3 className={s.sub}>{t.phone}</h3>
            <ul className={s.devices}>{DEVICES.map((k) => { const at = devices[k] ?? "unknown"; return <li key={k}><span>{t.devices[k]}</span><Badge tone={at === "granted" ? "good" : at === "denied" ? "bad" : "plain"}>{t.states[at]}</Badge></li>; })}</ul>
            <p className={s.quiet}>{t.change}</p>
          </Panel>
          <Panel id="leaves" title={t.leaves} note={t.leavesNote}>
            <ul className={s.leaves}>{[...(mine ? [account.mine.leaves] : []), ...t.out].map(([when, what]) => <li key={when}><ArrowUpRight size={18} aria-hidden="true" /><span><strong>{when}</strong>{what}</span></li>)}</ul>
          </Panel>
        </div>
      </div>
      {clear && <ClearSheet close={() => setClear(false)} />}
      {leave && <LeaveSheet close={() => setLeave(false)} />}
    </>
  );
}
