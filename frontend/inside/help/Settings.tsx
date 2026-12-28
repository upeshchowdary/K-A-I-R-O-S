"use client";
/** How should it look and speak? Each choice shows what it does the moment it is made. */
import { CircleHelp, Lock, Trash2 } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { catalog, useDemo, useHydrated } from "@/grain/app/data";
import { Button, Choice, Field, Ghost, Item, kit, List, PageHead, Panel, say, Select } from "@/inside/kit";
import { usePageControl } from "@/lib/assistant/store";
import { lt } from "@/lib/demo/types";
import { useI18n } from "@/lib/i18n";
import { useIsMine } from "@/lib/mine/who";
import { callState, serverCallState, setCallLang, subscribeCall } from "@/lib/voice/call";
import { useVoice } from "./CallBar";
import { setTrade, useTrade } from "../trade/store";
import { fill } from "../words";
import { ClearSheet } from "./Clear";
import { Comfort } from "./Comfort";
import s from "./more.module.css";

export function Settings() {
  const { d, locale } = useI18n();
  const t = d.inside.help.more.settings;
  const st = useDemo(), ready = useHydrated(), unit = useTrade((x) => x.unit), lang = useSyncExternalStore(subscribeCall, callState, serverCallState).lang, voice = useVoice();
  const [clear, setClear] = useState(false), mine = useIsMine();
  usePageControl("settings", (patch) => { if (["fontSize", "motion", "farmId", "seasonId"].some((k) => typeof patch[k] === "string")) say(t.saved); });
  if (!ready) return <><PageHead title={t.title} note={t.note} /><Ghost h="30rem" /></>;
  const seasons = catalog.SEASONS.filter((x) => x.farmId === st.farmId);
  const farm = (id: string) => { const f = catalog.FARMS.find((x) => x.id === id)!, old = { farmId: st.farmId, seasonId: st.seasonId }; useDemo.setState({ farmId: id, seasonId: catalog.SEASONS.find((x) => x.farmId === id)?.id ?? "" }); say(fill(t.farmSaved, { name: lt(f.name, locale) }), () => useDemo.setState(old)); };
  const kept = (f: () => void) => { f(); say(t.saved); };
  return (
    <>
      <Comfort />
      <PageHead title={t.title} note={t.note} />
      <div className={s.settings}>
        <div className={kit.stack}>
          <Panel id="text" title={t.text} note={t.textNote}>
            <div className={s.sample} aria-hidden="true"><strong>{t.sampleLine}</strong><span>{t.sampleUnder}</span></div>
            <Choice wide label={t.text} on={st.fontSize} set={(v) => kept(() => st.set("fontSize", v))} items={(["normal", "large"] as const).map((id) => ({ id, label: t.sizes[id], note: t.sizeNote[id] }))} />
          </Panel>
          <Panel id="motion" title={t.motion} note={t.motionNote}>
            <div className={s.sway} aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ "--i": i } as React.CSSProperties} />)}</div>
            <Choice wide label={t.motion} on={st.motion === "reduced" || st.motion === "off" ? "less" : "phone"} set={(v) => kept(() => st.set("motion", v === "less" ? "reduced" : null))} items={(["phone", "less"] as const).map((id) => ({ id, label: t.motions[id], note: t.motionHint[id] }))} />
          </Panel>
        </div>
        <div className={kit.stack}>
          {!mine && <Panel id="farm" title={t.farm} note={t.farmNote}>
            <div className={`${kit.form} ${s.form}`}>
              <Field label={t.farmPick}>{(a) => <Select {...a} value={st.farmId} onChange={(e) => farm(e.target.value)}>{catalog.FARMS.map((f) => <option key={f.id} value={f.id}>{lt(f.name, locale)}</option>)}</Select>}</Field>
              <Field label={t.season}>{(a) => <Select {...a} value={st.seasonId} disabled={!seasons.length} onChange={(e) => { const x = seasons.find((k) => k.id === e.target.value)!; st.set("seasonId", x.id); say(fill(t.seasonSaved, { name: lt(x.name, locale) })); }}>{seasons.length ? seasons.map((x) => <option key={x.id} value={x.id}>{lt(x.name, locale)}</option>) : <option value="">{t.noSeason}</option>}</Select>}</Field>
            </div>
          </Panel>}
          <Panel id="units" title={t.units} note={t.unitsNote}><div className={s.form}><Choice label={t.units} on={unit} set={(v) => kept(() => setTrade({ unit: v }))} items={(["bag", "q"] as const).map((id) => ({ id, label: t.unit[id] }))} /></div></Panel>
          {voice && <Panel id="voice" title={t.voice} note={t.voiceNote}><div className={s.form}><Choice label={t.voice} on={lang} set={(v) => kept(() => setCallLang(v))} items={(["te", "en"] as const).map((id) => ({ id, label: t.langs[id] }))} /></div></Panel>}
          <Panel id="else" title={t.other} flush>
            <List><Item icon={Lock} title={t.mine} note={t.mineNote} href="/app/more/data" /><Item icon={CircleHelp} title={t.about} note={t.aboutNote} href="/about" /></List>
          </Panel>
          <section className={s.last}><p>{t.clearNote}</p><Button look="danger" icon={Trash2} aria-haspopup="dialog" onClick={() => setClear(true)}>{t.clear}</Button></section>
        </div>
      </div>
      {clear && <ClearSheet close={() => setClear(false)} />}
    </>
  );
}
