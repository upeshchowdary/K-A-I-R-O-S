"use client";
/** Keeps what the pages write and the person's account the same, and never lets one person's things show for another. Draws nothing but a cover while things are brought in. */
import { CloudCheck, CloudOff, CloudUpload, Sprout } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { Badge, Button, Drawer, Note, Panel } from "@/inside/kit";
import { useDemo, useHydrated } from "@/grain/app/data";
import { useAssistantMemory } from "@/lib/assistant/memory";
import { useAssistant } from "@/lib/assistant/store";
import { inDemo } from "@/lib/auth/demo";
import { LEDGER_SEED } from "@/lib/demo/money";
import { account } from "@/lib/i18n/account";
import { bringTried, enterDemo, leaveTried, moveIn, onArrive, ownerNow, save, tourWaits, tried, unsaved, type Done } from "@/lib/mine/device";
import { useIsMine, who } from "@/lib/mine/who";
import { fill } from "../words";
import { useSupply } from "../supply/store";
import { useTrade } from "../trade/store";
import s from "./mine.module.css";

/** Fetched only for somebody new. */
const Tour = dynamic(() => import("./Tour"), { ssr: false });
const t = account.mine;
export const useSaved = create<{ state: Done | "busy" }>(() => ({ state: "saved" }));
const seeds = new Set(LEDGER_SEED.map((e) => e.id)), sample = (id: string) => seeds.has(id);

/** Pages keep a copy of what they read. When something comes in from elsewhere, that copy is read again. */
const STORES: Record<string, () => void> = { "kairos-demo": () => void useDemo.persist.rehydrate(), "kairos-trade": () => void useTrade.persist.rehydrate(), "kairos-supply": () => void useSupply.persist.rehydrate(), "kairos-assistant-memory": () => void useAssistantMemory.persist.rehydrate(), "kairos-assistant-session": () => void useAssistant.persist.rehydrate() };
const arrive = (name: string) => { if (STORES[name]) STORES[name](); else dispatchEvent(new StorageEvent("storage", { key: name })); };

const EVERY = 2500, LOOK = 60_000;
export function MineKeeper() {
  const ready = useHydrated(), [cover, setCover] = useState<"open" | "away" | null>(null), [try_, setTry] = useState<{ fields: number; entries: number } | null>(null), [tour, setTour] = useState(false);
  useEffect(() => { if (ready) delete document.documentElement.dataset.mine; }, [ready]);
  useEffect(() => {
    if (!ready) return; let live = true, user: string | null = null, timer: ReturnType<typeof setInterval> | undefined, later: ReturnType<typeof setTimeout> | undefined, asking = false, looked = 0; const mine = ownerNow();
    const go = async (look = false) => {
      if (!user || !live) return; if (!look && !unsaved()) return; useSaved.setState({ state: "busy" }); if (look) looked = Date.now();
      const r = await save(user, look); if (!live) return; useSaved.setState({ state: r }); if (r === "stranger") location.reload(); // somebody else is signed in, or nobody
    };
    onArrive(arrive);
    const begin = async () => {
      if (asking || user) return; asking = true; const { me, sure } = await who(); if (!live) return;
      // opened without a signal: say so, and ask again, or what is written now would wait for the next page load
      if (!sure) { asking = false; if (mine !== null && mine !== "demo") useSaved.setState({ state: "away" }); clearTimeout(later); later = setTimeout(() => void begin(), 15_000); return; }
      if (!me) { if (!inDemo()) return; if (mine !== "demo") { if (mine !== null) setCover("open"); await enterDemo(); if (mine !== null) return location.reload(); } if (live) setTour(tourWaits()); return; }
      if (mine !== me.id) { setCover("open"); try { await moveIn(me.id); location.reload(); } catch { if (live) setCover("away"); } return; }
      user = me.id; void go(true); timer = setInterval(() => void go(document.visibilityState === "visible" && Date.now() - looked > LOOK), EVERY); void tried(sample).then((n) => { if (!live) return; setTry(n); if (!n) setTour(tourWaits()); }); // one thing at a time: the guide waits for the answer about the demo
    };
    void begin();
    // another window of this browser signed in or out: what this one shows is no longer whose things lie here
    const other = (e: StorageEvent) => { if (e.key === "mine.owner" || e.key === null) location.reload(); else if (e.isTrusted && e.key && STORES[e.key]) STORES[e.key]!(); };
    const shown = (e: PageTransitionEvent) => { if (e.persisted && ownerNow() !== mine) location.reload(); };
    const seen = () => { if (!user) { if (document.visibilityState === "visible") void begin(); } else if (document.visibilityState === "hidden") void go(); else if (Date.now() - looked > 5000) void go(true); };
    addEventListener("storage", other); addEventListener("pageshow", shown); addEventListener("online", seen); document.addEventListener("visibilitychange", seen);
    return () => { live = false; clearInterval(timer); clearTimeout(later); removeEventListener("storage", other); removeEventListener("pageshow", shown); removeEventListener("online", seen); document.removeEventListener("visibilitychange", seen); };
  }, [ready]);
  const bring = async (yes: boolean) => { setTry(null); if (!yes) { leaveTried(); setTour(tourWaits()); return; } setCover("open"); await bringTried(sample); location.reload(); };
  if (cover) return <div className={s.cover} role="status"><Sprout size={34} aria-hidden="true" /><p>{cover === "open" ? t.opening : t.noOpen}</p>{cover === "away" && <Button look="main" onClick={() => location.reload()}>{t.again}</Button>}</div>;
  if (try_) { const what = [try_.fields && fill(try_.fields === 1 ? t.field : t.fields, { n: try_.fields }), try_.entries && fill(try_.entries === 1 ? t.entry : t.entries, { n: try_.entries })].filter(Boolean).join(t.and); return <Drawer low title={t.bring} note={fill(t.bringNote, { what })} close={() => setTry(null)}><div className={s.two}><Button big look="main" onClick={() => void bring(true)}>{t.yes}</Button><Button big look="plain" onClick={() => void bring(false)}>{t.no}</Button></div></Drawer>; }
  return tour ? <Tour /> : null;
}

const LOOKS = { saved: [CloudCheck, "good"], busy: [CloudUpload, "plain"], away: [CloudOff, "warn"], stranger: [CloudOff, "warn"], full: [CloudOff, "bad"] } as const;
/** In My data: where an account's things are, and whether the last change has arrived. */
export function MinePanel() {
  const mine = useIsMine(), { state } = useSaved(), [Icon, tone] = LOOKS[state]; if (!mine) return null;
  return <Panel id="mine" title={t.title} note={t.note} tools={<Badge tone={tone}><Icon size={13} aria-hidden="true" />{t.states[state]}</Badge>}>{state === "away" && <Note tone="warn" icon={CloudOff}>{t.awayNote}</Note>}{state === "full" && <Note tone="warn" icon={CloudOff}>{t.fullNote}</Note>}<p className={s.small}>{t.devices}</p></Panel>;
}
