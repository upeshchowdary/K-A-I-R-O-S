"use client";
/** Deleting everything: what goes is counted first, a copy can be taken, and only then the yes. */
import { Download, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { catalog, useDemo } from "@/grain/app/data";
import { Button, Drawer, Note, say } from "@/inside/kit";
import { useAssistantMemory } from "@/lib/assistant/memory";
import { useAssistant } from "@/lib/assistant/store";
import { LEDGER_SEED } from "@/lib/demo/money";
import { useI18n } from "@/lib/i18n";
import { isMine } from "@/lib/mine/who";
import { BARE } from "@/lib/store";
import { forgetBook } from "@/lib/farmbook/store";
import { cleanAnswers } from "@/lib/schemes/facts";
import { useLand } from "../maps/land";
import { useSupply } from "../supply/store";
import { useTrade } from "../trade/store";
import { clearOthers, clearTalk, countPhotos, ownKeys } from "./device";
import s from "./more.module.css";

const seeds = new Set(LEDGER_SEED.map((e) => e.id));
export type Kind = "money" | "jobs" | "notes" | "fields" | "shed" | "checks" | "photos" | "schemes" | "saved" | "chat";

/** How much of each kind a person has written down here. The sample farm's own records are not counted: they are not theirs. */
export function useKept(): { rows: { id: Kind; n: number }[]; all: number; photos: number } {
  const demo = useDemo(), trade = useTrade(), supply = useSupply(), land = useLand(), facts = useAssistantMemory((x) => x.facts.length), chats = useAssistant((x) => x.threads.length + (x.messages.length ? 1 : 0));
  const [photos, setPhotos] = useState(0);
  useEffect(() => { let on = true; void countPhotos().then((n) => { if (on) setPhotos(n); }); return () => { on = false; }; }, [supply, demo.ledger]);
  const ticks = Object.values(demo.checklist).reduce((a, x) => a + x.length, 0);
  const rows: { id: Kind; n: number }[] = [
    { id: "money", n: demo.ledger.filter((e) => !seeds.has(e.id)).length + Object.keys(trade.costs).length + trade.results.length + Number(!!trade.count) + Number(!!trade.draft) },
    { id: "jobs", n: demo.localTasks.length + Object.entries(demo.taskStatus).filter(([id, x]) => x !== "todo" && catalog.TASKS.some((k) => k.id === id)).length },
    { id: "notes", n: demo.observations.length + Object.keys(demo.seasonNotes).length },
    { id: "fields", n: demo.customFields.length + land.length },
    { id: "shed", n: Object.keys(supply.counts).length + supply.own.length + supply.quotes.length },
    { id: "checks", n: supply.checks.length + supply.slips.length + supply.mine.length + Object.keys(demo.actions).length },
    { id: "photos", n: photos },
    { id: "schemes", n: Object.keys(cleanAnswers(demo.schemeFacts._known)).length },
    { id: "saved", n: demo.bookmarks.length + ticks + demo.customScenarios.length },
    { id: "chat", n: facts + chats },
  ];
  return { rows, all: rows.reduce((a, r) => a + r.n, 0), photos };
}

/** Everything in one file, as it is kept. The photos are counted, not copied. */
export async function takeCopy() {
  const plain = (x: object) => Object.fromEntries(Object.entries(x).filter(([, v]) => typeof v !== "function"));
  const demo = plain(useDemo.getState()) as Record<string, unknown>, chat = useAssistant.getState();
  const other: Record<string, unknown> = {};
  for (const k of ownKeys()) { const raw = localStorage.getItem(k); try { other[k] = JSON.parse(raw ?? "null"); } catch { other[k] = raw; } }
  const day = new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
  const all = { made: new Date().toISOString(), note: "Money is in paise. Entries whose id does not belong to you are the sample farm.", yourEntries: useDemo.getState().ledger.filter((e) => !seeds.has(e.id)), farm: demo, money: plain(useTrade.getState()), stock: plain(useSupply.getState()), assistant: { remembers: useAssistantMemory.getState().facts, lately: useAssistantMemory.getState().episodes, chats: [...(chat.messages.length ? [{ title: "Open chat", messages: chat.messages }] : []), ...chat.threads] }, other, photos: { count: await countPhotos(), included: false } };
  const a = document.createElement("a"), url = URL.createObjectURL(new Blob([JSON.stringify(all, null, 2)], { type: "application/json" }));
  a.href = url; a.download = `kairos-my-data-${day}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Text size, movement and units are how the phone is set, not what was written down: they stay. */
export async function clearAll(): Promise<boolean> {
  const st = useDemo.getState(), { fontSize, motion, quality } = st, unit = useTrade.getState().unit;
  // first the server's copy is let go, so that the empty phone is neither filled again nor read as "take all of it back"
  await forgetBook();
  st.reset();
  useDemo.setState({ fontSize, motion, quality, ...(isMine() ? BARE : {}) });
  clearTalk();
  const ok = await clearOthers();
  useTrade.setState({ unit });
  return ok;
}

export function ClearSheet({ close }: { close: () => void }) {
  const { d } = useI18n();
  const t = d.inside.help.more.data;
  const { rows } = useKept(), mine = rows.filter((r) => r.n > 0);
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); const ok = await clearAll(); say(ok ? t.done : t.partly); close(); };
  return (
    <Drawer low title={t.sheet} note={t.sheetNote} close={close}>
      <div className={s.clear}>
        {mine.length ? <><p>{t.gone}</p><ul>{mine.map((r) => <li key={r.id}><b>{r.n}</b>{t.kinds[r.id]}</li>)}</ul></> : <p>{t.nothing}</p>}
        <Note>{t.stays}</Note>
        {mine.length > 0 && <Button icon={Download} big onClick={() => { void takeCopy().then(() => say(t.downloaded)); }}>{t.first}</Button>}
        <Button look="danger" big icon={Trash2} disabled={busy} onClick={() => void go()}>{t.yes}</Button>
        <Button look="plain" big onClick={close}>{t.no}</Button>
      </div>
    </Drawer>
  );
}
