"use client";
/** The three short forms of the farm: a note, a field, a job. Each opens as a drawer (a sheet on the phone), says what is wrong beside the field and saves on this device. */
import { Trash2 } from "lucide-react";
import Link from "@/inside/Link";
import { useRef, useState } from "react";
import { useDemo, useFields } from "@/grain/app/data";
import { addDays, useToday } from "@/grain/app/now";
import type { Field as Land } from "@/lib/demo/types";
import { useI18n } from "@/lib/i18n";
import { Area, Button, Choice, Drawer, Field, Input, kit, Note, say, Select } from "../kit";
import { fill, shortDay } from "../words";
import { READING, removeField, saveField, saveJob, saveNote, useOpenSeason, type ReadingId } from "./data";
import s from "./farm.module.css";
import { acresFrom, goodDay } from "./sums";
import { useSay } from "./words";

/** The drawer keeps its own way out (it slides), so a saved form presses its close button for it. While it slides a second tap must not save again. */
function useOut() {
  const ref = useRef<HTMLFormElement>(null), sent = useRef(false);
  return [ref, () => { sent.current = true; ref.current?.closest("dialog")?.querySelector<HTMLButtonElement>("header button")?.click(); }, sent] as const;
}
const RANGE: Record<ReadingId, [number, number]> = { water: [0, 60], grain: [5, 45], shoots: [1, 80] };

export function NoteForm({ fieldId, kind: first, close }: { fieldId?: string; kind?: ReadingId | "words"; close: () => void }) {
  const { t } = useSay();
  const n = t.note;
  const today = useToday();
  const fields = useFields();
  const [form, out, sent] = useOut();
  const [field, setField] = useState(fieldId ?? fields[0]?.id ?? "");
  const at = fields.find((f) => f.id === field);
  const [kind, setKind] = useState<ReadingId | "words">(first ?? (at?.stage === "mature" ? "grain" : at?.crop ? "water" : "words"));
  const [value, setValue] = useState("");
  const [words, setWords] = useState("");
  const [more, setMore] = useState("");
  const [day, setDay] = useState(today);
  const [bad, setBad] = useState<{ value?: string; words?: string; day?: string }>({});
  const r = kind === "words" ? null : t.readings[kind];
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (sent.current) return;
    const num = Number(value.replace(",", ".")), wrong: typeof bad = {};
    if (kind === "words") { if (!words.trim()) wrong.words = n.wordsBad; } else if (!value.trim() || !(num >= RANGE[kind][0] && num <= RANGE[kind][1])) wrong.value = r!.bad;
    if (!day || day > today) wrong.day = n.future; else if (!goodDay(day, addDays(today, -3650), today)) wrong.day = n.longAgo;
    setBad(wrong);
    if (Object.keys(wrong).length || !field) return;
    const undo = saveNote(kind === "words" ? { fieldId: field, date: day, type: words.trim().slice(0, 160), value: "", unit: "" } : { fieldId: field, date: day, type: READING[kind], value: String(Math.round(num * 10) / 10), unit: r!.unit, note: more.trim().slice(0, 280) || undefined });
    say(n.saved, undo);
    out();
  };
  return (
    <Drawer title={fieldId && at ? fill(n.titleFor, { field: at.name.en }) : n.title} note={t.onPhone} close={close}>
      {!fields.length ? <Note>{n.noFields}</Note> : (
        <form ref={form} className={kit.form} onSubmit={save} noValidate>
          {!fieldId && <Field label={n.field}>{(a) => <Select {...a} value={field} onChange={(e) => setField(e.target.value)}>{fields.map((f) => <option key={f.id} value={f.id}>{f.name.en}</option>)}</Select>}</Field>}
          <div className={s.group}><p>{n.kind}</p><Choice label={n.kind} on={kind} set={(k) => { setKind(k); setBad({}); }} items={[...(["water", "grain", "shoots"] as const).map((id) => ({ id: id as ReadingId | "words", label: t.readings[id].name })), { id: "words", label: n.words }]} /></div>
          {r ? <Field key={kind} label={r.ask} hint={r.hint} error={bad.value}>{(a) => <Input {...a} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value.slice(0, 6))} after={r.unit || undefined} />}</Field>
            : <Field label={n.wordsAsk} hint={n.wordsHint} error={bad.words}>{(a) => <Area {...a} maxLength={160} value={words} onChange={(e) => setWords(e.target.value)} />}</Field>}
          <Field label={n.when} error={bad.day}>{(a) => <Input {...a} type="date" max={today} value={day} onChange={(e) => setDay(e.target.value)} />}</Field>
          {r && <Field label={n.more} optional>{(a) => <Area {...a} rows={2} maxLength={280} value={more} onChange={(e) => setMore(e.target.value)} />}</Field>}
          <Button type="submit" look="main" big>{n.save}</Button>
        </form>)}
    </Drawer>
  );
}

const WATERS = ["Canal irrigation", "Borewell irrigation", "Rainfed"] as const;
export function FieldForm({ old, close, gone }: { old?: Land; close: () => void; gone?: () => void }) {
  const { t, land } = useSay();
  const f = t.field;
  const today = useToday();
  const fields = useFields();
  const season = useOpenSeason();
  const [form, out, sent] = useOut();
  const [name, setName] = useState(old?.name.en ?? "");
  const cents = old && !old.ring ? Math.round(old.areaAcres * 100) : 0;
  const [acre, setAcre] = useState(old ? String(Math.floor(cents / 100)) : "");
  const [cent, setCent] = useState(old && cents % 100 ? String(cents % 100) : "");
  const marked = !!old?.ring, l = useI18n().d.inside.land;
  const was = old && !old.untold ? (!old.crop ? "nothing" : old.crop.en === "Paddy" ? "paddy" : "other") : "paddy";
  const [crop, setCrop] = useState<"paddy" | "other" | "nothing">(was);
  const [other, setOther] = useState(was === "other" ? old!.crop!.en : "");
  const [variety, setVariety] = useState(old?.variety?.en ?? "");
  const [planted, setPlanted] = useState(old?.transplantDate ?? "");
  const [water, setWater] = useState<string>(WATERS.find((x) => x === old?.irrigation.en) ?? WATERS[0]);
  const [bad, setBad] = useState<{ name?: string; size?: string; other?: string; planted?: string }>({});
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (sent.current) return;
    const size = marked ? old!.areaAcres : acresFrom(acre, cent), wrong: typeof bad = {}, called = name.trim();
    if (!called) wrong.name = f.nameBad; else if (fields.some((x) => x.id !== old?.id && x.name.en.toLowerCase() === called.toLowerCase())) wrong.name = f.nameTaken;
    if (!marked && !(size > 0 && size < 100)) wrong.size = f.sizeBad;
    if (crop === "other" && !other.trim()) wrong.other = f.otherBad;
    // paddy is off the field within half a year; a coconut may be older than its owner
    if (crop !== "nothing" && planted && planted !== old?.transplantDate) { if (planted > today) wrong.planted = f.plantedBad; else if (!goodDay(planted, addDays(today, crop === "paddy" ? -300 : -36500), today)) wrong.planted = f.plantedOld; }
    setBad(wrong);
    if (Object.keys(wrong).length) { requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()); return; }
    const done = saveField({ name: called.slice(0, 60), acres: size, crop: crop === "nothing" ? null : crop === "paddy" ? "Paddy" : other.trim().slice(0, 40), variety: variety.trim().slice(0, 40), planted, water, seasonId: old?.seasonId ?? season }, today, old);
    say(fill(old ? f.changed : f.saved, { name: called }), done.undo);
    out();
  };
  return (
    <Drawer title={old ? f.edit : f.title} note={t.onPhone} close={close}>
      <form ref={form} className={kit.form} onSubmit={save} noValidate>
        <Field label={f.name} hint={f.nameHint} error={bad.name}>{(a) => <Input {...a} autoComplete="off" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />}</Field>
        {marked ? <Note><strong>{fill(l.size, { size: land(old!.areaAcres) })}.</strong> {l.sizeNote} <Link className={s.reshape} href={`/app/maps?selected=${old!.id}&reshape=1`}>{l.reshape}</Link></Note> : <div className={s.group}><Field label={f.size} hint={f.sizeHint} error={bad.size}>{(a) => <span className={s.two}><Input {...a} inputMode="decimal" autoComplete="off" aria-label={`${f.size}, ${f.acres}`} value={acre} onChange={(e) => setAcre(e.target.value.replace(/[^\d.]/g, "").slice(0, 5))} after={f.acres} /><Input inputMode="numeric" autoComplete="off" aria-label={`${f.size}, ${f.cents}`} value={cent} onChange={(e) => setCent(e.target.value.replace(/\D/g, "").slice(0, 2))} after={f.cents} /></span>}</Field></div>}
        <div className={s.group}><p>{f.crop}</p><Choice label={f.crop} on={crop} set={setCrop} items={(["paddy", "other", "nothing"] as const).map((id) => ({ id, label: f.crops[id] }))} /></div>
        {crop === "other" && <Field label={f.other} error={bad.other}>{(a) => <Input {...a} autoComplete="off" maxLength={40} value={other} onChange={(e) => setOther(e.target.value)} />}</Field>}
        {crop !== "nothing" && <>
          <Field label={f.variety} hint={crop === "paddy" ? f.varietyHint : undefined} optional>{(a) => <Input {...a} autoComplete="off" maxLength={40} value={variety} onChange={(e) => setVariety(e.target.value)} />}</Field>
          <Field label={f.planted} hint={f.plantedHint} error={bad.planted} optional>{(a) => <Input {...a} type="date" max={today} value={planted} onChange={(e) => setPlanted(e.target.value)} />}</Field>
        </>}
        <div className={s.group}><p>{f.water}</p><Choice label={f.water} on={water} set={setWater} items={WATERS.map((id) => ({ id: id as string, label: f.waters[id] }))} /></div>
        <Button type="submit" look="main" big>{f.save}</Button>
        {old && <div className={s.away}><Button look="danger" icon={Trash2} onClick={() => { const undo = removeField(old.id); say(fill(f.removed, { name: old.name.en }), undo); close(); gone?.(); }}>{f.remove}</Button><p>{f.removeNote}</p></div>}
      </form>
    </Drawer>
  );
}

export function JobForm({ fieldId, day: on, close, saved }: { fieldId?: string; day?: string; close: () => void; saved?: (day: string) => void }) {
  const { t } = useSay();
  const j = t.job;
  const today = useToday();
  const fields = useFields();
  const [form, out, sent] = useOut();
  const [what, setWhat] = useState("");
  const [field, setField] = useState(fieldId ?? fields[0]?.id ?? "");
  const [day, setDay] = useState(on && on >= today ? on : today);
  const [bad, setBad] = useState<{ what?: string; day?: string }>({});
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (sent.current) return;
    const wrong: typeof bad = {};
    if (!what.trim()) wrong.what = j.whatBad;
    if (!day || day < today) wrong.day = j.past; else if (!goodDay(day, today, addDays(today, 1096))) wrong.day = j.far;
    setBad(wrong);
    if (Object.keys(wrong).length || !field) return;
    const undo = saveJob({ fieldId: field, title: what.trim().slice(0, 120), due: day });
    say(fill(j.saved, { day: shortDay(day) }), undo);
    saved?.(day);
    out();
  };
  return (
    <Drawer title={j.title} note={t.onPhone} close={close}>
      {!fields.length ? <Note>{j.noFields}</Note> : (
        <form ref={form} className={kit.form} onSubmit={save} noValidate>
          <div className={s.group}>
            <Field label={j.what} error={bad.what}>{(a) => <Input {...a} autoComplete="off" maxLength={120} value={what} onChange={(e) => setWhat(e.target.value)} />}</Field>
            <div className={s.ideas}>{j.ideas.map((x) => <button key={x} type="button" aria-pressed={what === x} onClick={() => setWhat(x)}>{x}</button>)}</div>
          </div>
          <Field label={j.field}>{(a) => <Select {...a} value={field} onChange={(e) => setField(e.target.value)}>{fields.map((f) => <option key={f.id} value={f.id}>{f.name.en}</option>)}</Select>}</Field>
          <Field label={j.when} error={bad.day}>{(a) => <Input {...a} type="date" min={today} value={day} onChange={(e) => setDay(e.target.value)} />}</Field>
          <Button type="submit" look="main" big>{j.save}</Button>
        </form>)}
    </Drawer>
  );
}
/** True while the store still holds a field the farmer added, so its page can offer to change it. */
export const useOwn = (id: string) => { const marked = useFields().find((f) => f.id === id && f.ring), added = useDemo((x) => x.customFields.find((f) => f.id === id)); return marked ?? added; };
