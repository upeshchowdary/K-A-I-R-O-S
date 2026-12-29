"use client";
/** What a farmer reads first: the next job and why, then the farm itself, then the hours until tomorrow evening. It can also be heard. */
import { ArrowRight, Check, CloudRain, IndianRupee, MapPinned, SprayCan, Square, SquarePen, Undo2, Volume2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "@/inside/Link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useDemo, useHydrated, useNotes } from "@/grain/app/data";
import { useNow } from "@/grain/app/now";
import { useI18n } from "@/lib/i18n";
import { piecesOf } from "../land/cut";
import { LandView, type Sign } from "../land/LandView";
import { OWN, useMarked } from "../land/own";
import lv from "../land/land.module.css";
import { useDayJobs, useMoved } from "../today/data";
import { clock, dayTag, fill, rupee, shortDay } from "../words";
import { perBag, useDaysAhead, useHours, useLivePaddy, useWays } from "./data";
import { howGreen, useFieldStates, STATES } from "./FieldTable";
import { FarmView } from "./FarmView";
import { Hours } from "./Hours";
import { HOUR } from "./look";
import s from "./stage.module.css";

const small = (w: string) => (/^To/.test(w) ? w.toLowerCase() : w);

export function Stage({ open }: { open: (id: string) => void }) {
  const { d } = useI18n();
  const t = d.inside.stage, b = t.brief, f = d.inside.desk.fields;
  const now = useNow().getTime();
  const setTask = useDemo((x) => x.setTask);
  const [moved] = useMoved();
  const [last, setLast] = useState<string | null>(null);
  const jobs = useDayJobs(moved);
  const fields = useFieldStates();
  const notes = useNotes();
  const { now: air, window: good, hours, status } = useHours();
  const { days, dry, rain, lastDry } = useDaysAhead();
  const best = useWays()[0];
  const top = useLivePaddy().all[0];
  const job = jobs[0];
  const words = job ? d.inside.jobs[job.id] : undefined;
  const title = job ? words?.title ?? job.job.title.en : b.none;
  const when = job ? fill(b.when, { day: dayTag(job.when, now), time: clock(job.when) }) : "";
  const note = job ? words?.note ?? job.job.reason.en : b.noneNote;
  const at = (x: string) => Date.parse(x + ":00+05:30");
  // the weather's two lines keep their place while it is asked for, so nothing below them jumps when it comes
  const asking = status !== "error", wait = (id: string, icon: typeof SprayCan) => (asking ? [{ id, icon, tone: "plain", text: "" }] : []);
  const facts = [
    ...(hours.length ? [{ id: "spray", icon: SprayCan, tone: good ? "green" : "plain", text: good ? fill(b.spray, { day: small(dayTag(at(good.start), now)), from: clock(at(good.start)), to: clock(at(good.end)) }) : b.noSpray }] : wait("spray", SprayCan)),
    ...(days.length ? [{ id: "rain", icon: CloudRain, tone: "blue", text: !rain ? fill(b.dryAll, { n: days.length }) : dry === 0 ? cap(fill(b.wetNow, { rain: b.rains[rain.wet!] })) : dry === 1 ? fill(b.dryToday, { rain: b.rains[rain.wet!] }) : fill(b.dry, { day: shortDay(lastDry!), rain: b.rains[rain.wet!] }) }] : wait("rain", CloudRain)),
    ...(top || best ? [{ id: "offer", icon: IndianRupee, tone: "gold", text: top ? fill(b.live, { price: rupee(Math.round(perBag(top.now))), unit: t.units.perBag, name: top.name }) : fill(b.offer, { price: rupee(Math.round(perBag(best!.price))), unit: t.units.perBag, who: (best!.id === "govt" ? t.offers.names.govt! : t.offers.names[best!.id]!).replace(/^T/, "t") }) }] : []),
  ];
  const spoken = `${title}. ${when} ${note} ${facts.flatMap((x) => x.text || []).join(". ")}.`.replace(/₹([\d,]+)/g, "$1 rupees").replace(/(\d+)%/g, "$1 percent");
  // water stands in a field until a newer depth says otherwise; a note in words changes nothing
  const depth = (id: string) => Number.parseFloat(notes.filter((n) => n.fieldId === id && n.unit === "cm" && !notes.some((o) => o.correctionOf === n.id)).sort((p, q) => q.date.localeCompare(p.date))[0]?.value ?? "") || 0;
  const plots = fields.map((x) => ({ id: x.id, crop: x.state === "ready" ? ("ready" as const) : x.crop ? ("growing" as const) : ("rest" as const), grown: x.grown ?? 0, wet: depth(x.id) > 0 }));
  const names = fields.map((x) => ({ id: x.id, name: x.name, tone: STATES[x.state], fact: x.next && x.next.when - now < 72 * HOUR ? `${d.inside.jobs[x.next.id]?.short ?? x.next.title}, ${small(dayTag(x.next.when, now))}` : f.states[x.state] }));
  const lands = useMarked(), ready = useHydrated(), own = useDemo((x) => x.farmId === OWN.farmId), l = d.inside.land;
  // on a real field the picture from above says more than "not measured": the fact is the job, or what grows, or how green it stood
  const signs: Sign[] = names.map((n) => { const x = fields.find((k) => k.id === n.id)!; return { ...n, fact: factOf(x, n.fact, l) }; });
  // what waits for the farmer comes first, then the larger fields: Today shows the first three pieces large, My farm shows them all
  const order = useMemo(() => { const rank = (id: string) => { const x = fields.find((k) => k.id === id); return !x ? 9 : x.next || x.state === "look" || x.state === "ready" ? 0 : 1; }; return [...lands].sort((a, b) => rank(a.id) - rank(b.id) || b.acres - a.acres); }, [lands, fields]);
  const front = useMemo(() => { const ids = new Set(piecesOf(order).slice(0, MOST).flatMap((p) => p.fields.map((f) => f.id))); return order.filter((x) => ids.has(x.id)); }, [order]);
  const left = lands.length - front.length, untold = fields.find((x) => x.untold);
  return (
    <section className={s.stage} aria-labelledby="next">
      <div className={s.scene}>
        <div className={s.say}>
          <p className={s.kicker}>{b.next}</p>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={job?.id ?? "none"} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
              <h2 id="next">{title}</h2>
              <p className={s.why}><strong>{when}</strong> {note}</p>
            </motion.div>
          </AnimatePresence>
          <div className={s.acts}>
            {job && <button type="button" className={s.done} onClick={() => { setTask(job.id, "done"); setLast(job.id); }}><Check size={18} strokeWidth={2.6} aria-hidden="true" />{b.done}</button>}
            {last && <button type="button" className={s.ghostly} onClick={() => { setTask(last, "todo"); setLast(null); }}><Undo2 size={17} aria-hidden="true" />{b.undo}</button>}
            {!job && untold && <Link className={s.done} href={`/app/farm/fields/${untold.id}?tell=1`}><SquarePen size={17} aria-hidden="true" />{fill(l.tellOf, { name: untold.name })}</Link>}
            <Listen text={spoken} words={{ on: b.listen, off: b.stop }} />
          </div>
        </div>
        <ul className={s.facts}>{facts.map((x) => <li key={x.id} data-wait={x.text ? undefined : ""} aria-hidden={!x.text || undefined}><span data-tone={x.tone}><x.icon size={16} strokeWidth={2} aria-hidden="true" /></span>{x.text}</li>)}</ul>
        {!ready ? <div className={s.hold} aria-hidden="true" /> : lands.length ? (
          <LandView lands={front} signs={signs} pick={(id) => { if (id) open(id); }} room={(w, h, tall) => (tall ? { x: 10, y: 6, w: w - 20, h: h - 12 } : { x: Math.max(w * 0.37, 400), y: 16, w: w - Math.max(w * 0.37, 400) - 24, h: h - 112 })}>
            {left > 0 && <Link className={lv.go} href="/app/farm">{left === 1 ? l.moreOne : fill(l.more, { n: left })}<ArrowRight size={16} aria-hidden="true" /></Link>}
          </LandView>
        ) : own ? <div className={lv.invite}><strong>{l.invite.none}</strong><p>{l.invite.noneNote}</p><Link className={lv.go} href="/app/maps?mark=new"><MapPinned size={17} aria-hidden="true" />{l.invite.mark}</Link></div> : <>
          <FarmView plots={plots} names={names} wind={air?.windKmh ?? 6} open={open} />
          <p className={lv.sample}>{l.invite.sample}<Link className={lv.go} href="/app/maps?mark=new"><MapPinned size={16} aria-hidden="true" />{l.invite.mark}</Link></p>
          <p className={s.legend}>{b.plant}</p>
        </>}
      </div>
      <Hours jobs={jobs} />
    </section>
  );
}
const MOST = 3;
type Words = ReturnType<typeof useI18n>["d"]["inside"]["land"];
/** What stands under the name of a marked field. A job that is near keeps its place. */
export function factOf(x: Pick<ReturnType<typeof useFieldStates>[number], "next" | "last" | "untold" | "crop" | "sky" | "mown"> & { state: string }, said: string, l: Words): string {
  if (x.next && !Object.values(l.sign).includes(said) && x.next.when - Date.now() < 72 * HOUR) return said;
  const seen = x.last?.value != null ? fill(l.sign[howGreen(x.last.value)], { day: shortDay(x.last.date) }) : null;
  if (x.mown) return fill(l.sign.mown, { day: shortDay(x.last!.date) });
  if (!seen && x.sky === "wait" && x.state !== "ready" && x.state !== "look") return l.health.wait;
  return x.untold ? seen ?? l.sign.untold : x.state === "look" || x.state === "ready" || !x.crop ? said : seen ?? said;
}
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** Reads the morning aloud with the phone's own voice. The button's lines move while it speaks. */
function Listen({ text, words }: { text: string; words: { on: string; off: string } }) {
  const [on, setOn] = useState(false);
  const talking = useRef(false);
  useEffect(() => { const hush = () => { if (talking.current) speechSynthesis.cancel(); }; addEventListener("pagehide", hush); return () => { removeEventListener("pagehide", hush); hush(); }; }, []);
  const press = () => {
    if (!("speechSynthesis" in window)) return;
    speechSynthesis.cancel();
    if (on) { talking.current = false; setOn(false); return; }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-IN"; u.rate = 0.94;
    u.onend = u.onerror = () => { talking.current = false; setOn(false); };
    talking.current = true; setOn(true); speechSynthesis.speak(u);
  };
  return <button type="button" className={s.listen} aria-pressed={on} onClick={press}>{on ? <Square size={14} fill="currentColor" aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}{on ? words.off : words.on}<span aria-hidden="true">{[0, 1, 2, 3, 4].map((i) => <i key={i} style={{ "--i": i } as React.CSSProperties} />)}</span></button>;
}
