"use client";
/** What the farm pages show, and the few ways they change it. Fields, jobs and notes are kept on this device; connecting the backend changes only this file. */
import { useMemo } from "react";
import { catalog, useDemo, useFarmSeasons, useFields, useJobs, useMoney, useNotes, type Job } from "@/grain/app/data";
import { addDays, daysTo, useToday } from "@/grain/app/now";
import type { Field, Observation } from "@/lib/demo/types";
import { agroOf } from "@/lib/grow/agro-data";
import { calendar } from "@/lib/grow/climate";
import { CROPS } from "@/lib/grow/crops";
import type { CropId } from "@/lib/grow/types";
import { useFieldStates } from "../desk/FieldTable";
import type { Plot } from "../desk/farm";
import { land, OWN } from "../land/own";
import { readLand } from "../maps/land";
import { useDayJobs, useMoved } from "../today/data";
import { hourIst, istMs } from "../words";
import { shaped } from "./rows";
import { stageAt } from "./sums";

/** Readings are saved under these names, so every page that lists them says the same thing. */
export const READING = { water: "Standing water depth", grain: "Grain moisture", shoots: "Shoots a plant" } as const;
export type ReadingId = keyof typeof READING;
export const readingOf = (type: string): ReadingId | null => (/water/i.test(type) && !/content/i.test(type) ? "water" : /moisture/i.test(type) ? "grain" : /shoots|tiller/i.test(type) ? "shoots" : null);
/** The government centre and most mills want grain at or under this before it is cut and dried (the sample farm's own rule for booking a harvester). */
export const CUT_AT = 20;

export type State = "good" | "look" | "ready" | "rest" | "fresh" | "untold";
export const TONES = { good: "good", look: "warn", ready: "info", rest: "plain", fresh: "plain", untold: "plain" } as const;
export type Patch = ReturnType<typeof usePatches>[number];

/** One line a field: its crop, how far it has grown, what was measured last and what it is waiting for. */
export function usePatches() {
  const rows = useFieldStates();
  const fields = useFields();
  const notes = useNotes();
  const aims = useDemo((s) => s.seasonNotes);
  return useMemo(() => rows.map((r) => {
    const field = fields.find((f) => f.id === r.id)!;
    const mine = live(notes.filter((n) => n.fieldId === r.id));
    const read = (id: ReadingId) => { const n = mine.find((x) => readingOf(x.type.en) === id && Number.isFinite(parseFloat(x.value))); return n ? { value: parseFloat(n.value), day: n.date } : null; };
    const own = !shaped(r.id) && !catalog.FIELDS.some((f) => f.id === r.id);
    const water = read("water"), grain = read("grain");
    // "on track" needs something behind it: a picture from above or a reading, not only a crop's name
    const state: State = r.state === "good" && !r.last && !mine.some((n) => n.value) ? "fresh" : r.state, wrote = mine.find((n) => !n.value) ?? null;
    const planted = field.transplantDate ?? field.sowDate ?? null, plantId = cropId(r.crop), sure = plantId === "paddy" || plantId === "groundnut"; // the only crops whose length these pages know
    const grown = r.grown === null || !sure ? null : Math.max(0, r.grown);
    const plot: Plot = { id: r.id, crop: r.state === "ready" ? "ready" : r.crop ? "growing" : "rest", grown: grown ?? 0.3, wet: (water?.value ?? 0) > 0 && !!r.crop && r.state !== "ready" };
    return { ...r, stage: (r.untold ? "untold" : r.crop && !sure ? "growing" : r.stage) as string, field, state, own, planted, grown, plot, water, grain, wrote, notes: mine, harvest: r.crop && planted && sure ? addDays(planted, r.long) : null, life: r.crop && planted && sure ? calendar(agroOf(plantId!), planted, r.long) : null, seasonId: field.seasonId, aim: Number(aims[field.seasonId]?.targetMoisture) || CUT_AT };
  }), [rows, fields, notes, aims]);
}
/** Paddy, Black gram: the crop the growing rules know, by the first word of its name. */
export const cropId = (name: string | null | undefined): CropId | null => { const n = name?.trim().toLowerCase(); return n ? ((Object.keys(CROPS) as CropId[]).find((id) => n.startsWith(CROPS[id].name.en.toLowerCase().split(" ")[0]!)) ?? null) : null; };
/** A corrected reading steps aside for its correction. */
const live = (notes: Observation[]) => notes.filter((n) => !notes.some((x) => x.correctionOf === n.id));

/** The jobs that wait and the ones that are done, each with the day it stands on now. */
export function useWork() {
  const [moved, move] = useMoved();
  const open = useDayJobs(moved);
  const jobs = useJobs();
  const done = useMemo(() => jobs.filter((j) => j.status === "done").map((job) => ({ id: job.id, job, when: moved[job.id] ?? istMs(job.due.slice(0, 10), 8) })).sort((a, b) => b.when - a.when), [jobs, moved]);
  return { open, done, moved, move };
}
export type { Job };

/** A season with the day it began (the farmer's own date wins), the day its first field can be cut, and its fields. */
export function useSeasonLines() {
  const seasons = useFarmSeasons();
  const notes = useDemo((s) => s.seasonNotes);
  const patches = usePatches();
  const today = useToday();
  return useMemo(() => seasons.map((s) => {
    const mine = patches.filter((p) => p.seasonId === s.id);
    const start = notes[s.id]?.sowDate ?? s.start;
    const cuts = mine.flatMap((p) => (p.harvest ? [p.harvest] : [])).sort();
    const planted = mine.flatMap((p) => (p.planted && p.planted > start ? [p.planted] : [])).sort()[0] ?? null;
    const end = s.end > start ? s.end : addDays(start, 30);
    const cut = cuts[0] && cuts[0] > start && cuts[0] < end ? cuts[0] : null;
    return { ...s, start, end, cut, planted, fields: mine, days: daysTo(start, end), day: Math.max(0, daysTo(start, today)), note: notes[s.id] ?? null, over: s.status === "closed" || today > end };
  }), [seasons, notes, patches, today]);
}
export type SeasonLine = ReturnType<typeof useSeasonLines>[number];

/** Money entries of one season, as rupees with a sign, oldest first. Entries made and then taken back are left out. */
export function useSeasonMoney(id: string) {
  const money = useMoney();
  return useMemo(() => money.filter((e) => e.seasonId === id && e.status === "posted" && (e.kind === "sale" || e.kind === "expense")).map((e) => ({ id: e.id, day: e.date, what: e.description.en.replace(/\s*[(—].*$/, ""), sale: e.kind === "sale", planned: e.basis !== "actual", amount: (e.amount / 100) * (e.kind === "sale" ? 1 : -1) })).sort((a, b) => a.day.localeCompare(b.day)), [money, id]);
}

// ---- what a person can change
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
type Note = { fieldId: string; date: string; type: string; value: string; unit: string; note?: string };
/** Saves a note and hands back the way to take it away again. */
export function saveNote(n: Note) {
  const id = uid("lobs");
  const s = useDemo.getState();
  s.set("observations", [...s.observations, { id, ...n }]);
  return () => removeNote(id);
}
export function removeNote(id: string) {
  const s = useDemo.getState(), gone = s.observations.find((o) => o.id === id);
  s.set("observations", s.observations.filter((o) => o.id !== id));
  return () => { const now = useDemo.getState(); if (gone && !now.observations.some((o) => o.id === id)) now.set("observations", [...now.observations, gone]); };
}
export function saveJob(j: { fieldId: string; title: string; due: string }) {
  const id = uid("ltask"), s = useDemo.getState();
  s.set("localTasks", [...s.localTasks, { id, ...j }]);
  return () => removeJob(id);
}
/** Puts a job on another day at the same hour. Hands back the way to where it stood. */
export function moveJob(move: (id: string, when: number | undefined) => void, moved: Record<string, number>, job: { id: string; when: number }, day: string) {
  const before = moved[job.id];
  move(job.id, istMs(day, hourIst(job.when)));
  return () => move(job.id, before);
}
export function removeJob(id: string) {
  const s = useDemo.getState(), gone = s.localTasks.find((t) => t.id === id);
  s.set("localTasks", s.localTasks.filter((t) => t.id !== id));
  return () => { const now = useDemo.getState(); if (gone && !now.localTasks.some((t) => t.id === id)) now.set("localTasks", [...now.localTasks, gone]); };
}

export interface NewField { name: string; acres: number; crop: string | null; variety: string; planted: string; water: string; seasonId: string }
export function saveField(f: NewField, today: string, old?: Field) {
  const s = useDemo.getState();
  // a marked field keeps its size from the map; only what grows on it is told here
  if (old && readLand().some((l) => l.id === old.id)) return { id: old.id, undo: land.change(old.id, { name: f.name, about: { crop: f.crop, variety: f.crop ? f.variety : "", planted: f.crop ? f.planted : "", water: f.water } }) };
  const field: Field = {
    ...(old ?? { id: uid("fld-local"), farmId: s.farmId, recordedAreaUnit: "acre" as const, geometryVersion: 1, geometryUpdated: today, soilType: { en: "Not recorded" }, quality: "fair" as const }),
    name: { en: f.name }, areaAcres: f.acres, crop: f.crop ? { en: f.crop } : null, variety: f.crop && f.variety ? { en: f.variety } : null, transplantDate: f.crop && f.planted ? f.planted : undefined,
    stage: !f.crop ? "fallow" : cropId(f.crop) === "paddy" ? stageAt(f.planted ? daysTo(f.planted, today) : null, 110) : "tillering", seasonId: f.seasonId, irrigation: { en: f.water },
  };
  const before = s.customFields;
  if (old) s.set("customFields", before.map((x) => (x.id === old.id ? field : x))); else s.addField(field);
  return { id: field.id, undo: () => useDemo.getState().set("customFields", before) };
}
export function removeField(id: string) {
  if (readLand().some((l) => l.id === id)) return land.remove(id);
  const before = useDemo.getState().customFields;
  useDemo.getState().set("customFields", before.filter((f) => f.id !== id));
  return () => useDemo.getState().set("customFields", before);
}
/** The farmer's own dates and aims for a season. */
export function saveSeason(id: string, note: { sowDate?: string; targetMoisture?: string; note?: string }) {
  const before = useDemo.getState().seasonNotes;
  useDemo.getState().saveSeasonNote(id, note);
  return () => useDemo.getState().set("seasonNotes", before);
}
/** The season a new field belongs to: the newest one that is still open. */
export const useOpenSeason = () => { const s = useFarmSeasons(); return (s.filter((x) => x.status === "active").sort((a, b) => b.start.localeCompare(a.start))[0] ?? s[0])?.id ?? OWN.seasonId; };
