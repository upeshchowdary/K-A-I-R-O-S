"use client";
/** What the assistant wants to write down: every value in plain words, and nothing happens before a yes. */
import { Check, Undo2, X } from "lucide-react";
import { catalog, useFields } from "@/grain/app/data";
import { Badge, Button, Facts, say } from "@/inside/kit";
import { categoryOf, executeConfirmedProposal } from "@/lib/assistant/executor";
import { useAssistantMemory } from "@/lib/assistant/memory";
import { useAssistant, type AssistantChatMessage } from "@/lib/assistant/store";
import type { ConfirmationProposal } from "@/lib/assistant/types";
import { lt } from "@/lib/demo/types";
import { formatDay, formatMoney, parseRupees } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useIsMine } from "@/lib/mine/who";
import { questionById } from "@/lib/schemes/facts";
import { useDemo } from "@/lib/store";
import { fill } from "../words";
import { clearOthers } from "./device";
import { slipsOf, stateOf } from "./slips";
import s from "./ask.module.css";


let count = 0;
const tell = (text: string, ok: boolean) => useAssistant.getState().addMessage({ id: `sys-${Date.now().toString(36)}-${(count += 1)}`, who: "kairos", text, createdAt: new Date().toISOString(), state: ok ? "done" : "error" });

/** The values as a person would say them. Whatever is not known here is shown the way the assistant wrote it, never left out. */
function useRows() {
  const { d, locale } = useI18n();
  const t = d.inside.help.ask, parts = d.inside.desk.costs.parts as Record<string, string>;
  const fields = useFields(), ledger = useDemo((x) => x.ledger), own = useDemo((x) => x.localTasks);
  return (p: ConfirmationProposal): [string, string][] => Object.entries(p.payload).filter(([, v]) => v !== null && v !== "").map(([k, v]) => {
    const text = String(v), detail = p.details.find((x) => x.value === text);
    const name = t.keys[k] ?? detail?.label ?? k;
    if (k === "amountRupees" || k === "amount") { const paise = parseRupees(text); return [name, paise === null ? text : formatMoney(paise)]; } // to the paisa: what is agreed is what is written
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return [name, formatDay(text)];
    if (k === "category" && p.operation === "add_ledger_entry") { const c = categoryOf(p.payload.kind === "sale" ? "sale" : "expense", text); return [name, parts[c] ?? t.kinds[c] ?? c]; }
    if (k === "fieldId") return [name, lt([...catalog.FIELDS, ...fields].find((f) => f.id === text)?.name, locale) || text];
    if (k === "taskId") return [name, lt(catalog.TASKS.find((x) => x.id === text)?.title, locale) || own.find((x) => x.id === text)?.title || text];
    if (k === "entryId") return [name, lt(ledger.find((x) => x.id === text)?.description, locale) || text];
    if (k === "seasonId") return [name, lt(catalog.SEASONS.find((x) => x.id === text)?.name, locale) || text];
    if (k === "groupId") return [name, lt(catalog.GROUPS.find((x) => x.id === text)?.title, locale) || text];
    if (k === "factKey") return [name, lt(questionById(text)?.ask, locale) || text];
    if (k === "areaAcres") return [name, fill(t.acres, { n: text })];
    return [name, t.kinds[text] ?? text];
  });
}

const KEYS = ["ledger", "localTasks", "taskStatus", "observations", "customFields", "groupMember", "consent", "schemeFacts"] as const;
type Kept = Partial<Pick<ReturnType<typeof useDemo.getState>, (typeof KEYS)[number]>>;
const pick = (): Kept => { const now = useDemo.getState(); return Object.fromEntries(KEYS.map((k) => [k, now[k]])) as Kept; };
/** What each yes changed. The way back is open for as long as nothing else has been written since. */
const backs = new Map<string, { before: Kept; after: Kept; ids: string[] }>();
const same = (b: { after: Kept }) => { const now = useDemo.getState(); return KEYS.every((k) => now[k] === b.after[k]); };

/** Does what was agreed and says so. */
export function useSlips(m: AssistantChatMessage, route: string, loud?: boolean) {
  const { d } = useI18n();
  const t = d.inside.help.ask;
  const setState = useAssistant((x) => x.setProposalStatus);
  const undo = (id: string) => { const b = backs.get(id); if (!b || !same(b)) return; useDemo.setState(b.before); b.ids.forEach((x) => { backs.delete(x); setState(m.id, x, "cancelled"); }); tell(t.takenBack, true); };
  const agree = (asked: ConfirmationProposal[]) => {
    // a second tap, or the same slip pressed in another place, writes nothing twice
    const now = useAssistant.getState().messages.find((x) => x.id === m.id) ?? m, list = asked.filter((p) => stateOf(now, p.id) === "pending"); if (!list.length) return;
    const before = pick(), done: string[] = [], said: string[] = [];
    for (const p of list) {
      const r = executeConfirmedProposal(p);
      if (r.ok && p.operation === "reset_demo_data") void clearOthers();
      setState(m.id, p.id, r.ok ? "confirmed" : "cancelled");
      said.push(r.message);
      if (r.ok) done.push(p.id);
    }
    const reset = list.some((p) => p.operation === "reset_demo_data");
    if (done.length) { useAssistantMemory.getState().addEpisode(said.join(" "), list.filter((p) => done.includes(p.id)).map((p) => p.operation), route); if (!reset) { const b = { before, after: pick(), ids: done }; done.forEach((id) => backs.set(id, b)); } }
    tell(said.join("\n"), done.length === list.length);
    if (done.length && loud) say(t.saved, reset ? undefined : () => undo(done[0]!));
  };
  const refuse = (list: ConfirmationProposal[]) => { list.forEach((p) => setState(m.id, p.id, "cancelled")); tell(list.length > 1 ? t.say.cancelledAll : fill(t.say.cancelled, { what: nameOf(list[0]!, t.ops) }), true); };
  return { agree, refuse, undo };
}
/** True while the farm's record is exactly as this yes left it. */
const useBack = (id: string) => useDemo(() => { const b = backs.get(id); return !!b && same(b); });

const nameOf = (p: ConfirmationProposal, ops: Record<string, string>) => (ops[p.operation] ?? p.title).replace(/\?$/, "").toLowerCase();

function Slip({ p, at, spoken, agree, refuse, undo }: { p: ConfirmationProposal; at: string; /** on a call the voice says "tap Confirm", so that is what the button says */ spoken?: boolean; agree: () => void; refuse: () => void; undo: () => void }) {
  const { d } = useI18n();
  const t = d.inside.help.ask;
  const mine = useIsMine(), rows = useRows(), back = useBack(p.id), clear = p.operation === "reset_demo_data", name = t.ops[p.operation] ?? p.title;
  return (
    <section className={s.slip} data-at={at} aria-label={name}>
      <header><strong>{name}</strong>{at !== "pending" && <span>{at === "confirmed" && back && <Button look="plain" icon={Undo2} onClick={undo}>{t.undo}</Button>}<Badge tone={at === "confirmed" ? "good" : "plain"}>{at === "confirmed" ? t.saved : t.notSaved}</Badge></span>}</header>
      {clear ? <p>{mine ? t.resetOwn : t.resetNote}</p> : <Facts rows={rows(p)} />}
      {at === "pending" && <footer><Button look={clear ? "danger" : "main"} icon={Check} onClick={agree}>{clear ? t.clearIt : spoken ? t.confirm : t.yes}</Button><Button icon={X} onClick={refuse}>{t.no}</Button></footer>}
    </section>
  );
}

export function Slips({ m, route, open }: { m: AssistantChatMessage; route: string; /** only those still waiting, for the call bar */ open?: boolean }) {
  const { d } = useI18n();
  const t = d.inside.help.ask;
  const { agree, refuse, undo } = useSlips(m, route, open);
  const all = slipsOf(m), waiting = all.filter((p) => stateOf(m, p.id) === "pending"), shown = open ? waiting : all;
  if (!shown.length) return null;
  return (
    <div className={s.slips}>
      {waiting.length > 1 && <div className={s.many}><p>{fill(t.waiting, { n: waiting.length })}</p><Button look="main" icon={Check} onClick={() => agree(waiting)}>{fill(t.yesAll, { n: waiting.length })}</Button><Button onClick={() => refuse(waiting)}>{t.noAll}</Button></div>}
      {shown.map((p) => <Slip key={p.id} p={p} spoken={open} at={stateOf(m, p.id)} agree={() => agree([p])} refuse={() => refuse([p])} undo={() => undo(p.id)} />)}
    </div>
  );
}
