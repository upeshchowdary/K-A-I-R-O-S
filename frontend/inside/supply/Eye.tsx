"use client";
/** What is wrong with this leaf? What is this pack? One photo, large; the answer rises over it. The reading itself is the site's own live route. */
import { Bug, Camera, Check as Tickmark, ImageUp, Leaf, Package, RotateCcw, ScanEye, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { eyeSamples, prepare, readPhoto, readSample, type Prepared } from "@/lib/data/eye";
import type { EyeKind, EyeReading } from "@/lib/eye/types";
import { Badge, Button, Note, PageHead, Panel, Tile } from "../kit";
import { clock, fill } from "../words";
import { Details, Verdict } from "./Reading";
import { Sack } from "./Sack";
import s from "./eye.module.css";

const MOST = 25 * 1024 * 1024, readAt = () => Date.now();
type Wrong = "decode" | "size" | "type" | "failed" | "busy" | "off" | "camera";
type View = { s: "start" } | { s: "camera" } | { s: "work"; step: number } | { s: "done"; reading: EyeReading; ask: boolean; sample: string | null; at: number } | { s: "wrong"; why: Wrong };
const KINDS: EyeKind[] = ["leaf", "pesticide", "fertilizer"];
const ORDER = ["unsure", "blast", "bacterial_leaf_blight", "healthy", "pesticide", "urea", "dap", "blurry"];
const PICTURE: Record<string, string> = { unsure: "/eye/spots.webp", blast: "/eye/blast.webp", bacterial_leaf_blight: "/eye/blight.webp", healthy: "/eye/healthy.webp", blurry: "/eye/spots.webp" };

export function Eye() {
  const { d } = useI18n(), t = d.inside.supply.eye;
  const [view, setView] = useState<View>({ s: "start" });
  const [photo, setPhoto] = useState<string | null>(null), [sample, setSample] = useState<string | null>(null), [tall, setTall] = useState(false), [over, setOver] = useState(false);
  const ready = useRef<Prepared | null>(null), job = useRef(0), file = useRef<HTMLInputElement>(null), cam = useRef<HTMLInputElement>(null), video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null), sheet = useRef<HTMLDivElement>(null), stage = useRef<HTMLElement>(null);

  const stop = useCallback(() => { stream.current?.getTracks().forEach((x) => x.stop()); stream.current = null; }, []);
  useEffect(() => () => { stop(); if (photo) URL.revokeObjectURL(photo); }, [stop, photo]);

  const finish = (id: number, r: Awaited<ReturnType<typeof readPhoto>>, from: string | null) => {
    if (id !== job.current) return;
    if (!r.data) return setView({ s: "wrong", why: r.uncertainty?.en === "busy" ? "busy" : "failed" });
    // without the live service the adapter answers with a sample: never lay that over a farmer's own photo
    if (!from && r.source?.id !== "eye-live" && r.data.answer.kind !== "unclear") return setView({ s: "wrong", why: "off" });
    setView({ s: "done", reading: r.data, ask: r.status === "partial", sample: from, at: readAt() });
    requestAnimationFrame(() => sheet.current?.focus({ preventScroll: true }));
  };
  const take = async (f: Blob | undefined) => {
    if (!f) return;
    stop(); const id = ++job.current; setSample(null);
    if (f.size > MOST) return setView({ s: "wrong", why: "size" });
    if (f.type && !f.type.startsWith("image/")) return setView({ s: "wrong", why: "type" });
    setView({ s: "work", step: 0 });
    try {
      const p = await prepare(f);
      if (id !== job.current) return URL.revokeObjectURL(p.previewUrl);
      ready.current = p; setPhoto(p.previewUrl); setView({ s: "work", step: p.quality.ok ? 1 : 2 }); stage.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      finish(id, await readPhoto(p), null);
    } catch (e) { if (id === job.current) setView({ s: "wrong", why: (e as Error).message === "decode" ? "decode" : "failed" }); }
  };
  const readAs = async (kind?: EyeKind) => {
    const p = ready.current; if (!p) return;
    const id = ++job.current; setView({ s: "work", step: kind ? 2 : 1 });
    try { finish(id, await readPhoto(p, kind), null); } catch { if (id === job.current) setView({ s: "wrong", why: "failed" }); }
  };
  const trySample = async (sid: string) => {
    stop(); const id = ++job.current; ready.current = null; setPhoto(null); setSample(sid); setTall(false); setView({ s: "work", step: 1 }); stage.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    finish(id, await readSample(sid), sid);
  };
  const reset = () => { job.current += 1; stop(); ready.current = null; setPhoto(null); setSample(null); setView({ s: "start" }); };
  const openCamera = async () => {
    // on a phone the phone's own camera, with its focus and flash; on a computer a live view in the frame
    if (matchMedia("(pointer: coarse)").matches || !navigator.mediaDevices?.getUserMedia) return cam.current?.click();
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } }, audio: false });
      stream.current = st; setPhoto(null); setSample(null); setView({ s: "camera" });
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = st; void video.current.play(); } });
    } catch { setView({ s: "wrong", why: "camera" }); }
  };
  const capture = () => {
    const v = video.current; if (!v?.videoWidth) return;
    const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext("2d")!.drawImage(v, 0, 0);
    c.toBlob((b) => void take(b ?? undefined), "image/jpeg", 0.92);
  };
  useEffect(() => {
    const paste = (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); void take(f); } };
    addEventListener("paste", paste); return () => removeEventListener("paste", paste);
  });

  const done = view.s === "done" ? view : null, a = done?.reading.answer, busy = view.s === "work";
  const live = done && !done.sample ? done.at : null;
  const shown = photo ?? (sample ? PICTURE[sample] ?? null : view.s === "start" || view.s === "wrong" ? PICTURE.unsure! : null);
  return (
    <>
      <PageHead title={t.title} note={t.note} />
      <section ref={stage} className={s.stage} data-view={view.s} data-over={over || undefined} aria-label={t.title} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}>
        <div className={s.frame} data-tall={tall || undefined} aria-busy={busy}>
          {view.s === "camera" ? <video ref={video} playsInline muted /> : shown ? (
            // eslint-disable-next-line @next/next/no-img-element -- the farmer's own photo lives only in this browser
            <img key={shown + sample} src={shown} alt={sample ? t.pictures[sample] : photo ? t.kinds.leaf : ""} data-blur={sample === "blurry" || undefined} onLoad={(e) => setTall(!sample && e.currentTarget.naturalHeight > e.currentTarget.naturalWidth)} />
          ) : sample && <Drawn id={sample} />}
          {(view.s === "start" || view.s === "camera") && <span className={s.corners} aria-hidden="true"><i /><i /><i /><i /></span>}
          {busy && <span className={s.scan} aria-hidden="true" />}
          {view.s === "start" && <span className={s.hint}><Tickmark size={15} strokeWidth={2.6} aria-hidden="true" />{t.good}</span>}
          {(sample && t.credits[sample] || (!photo && !sample && view.s === "start")) && <small className={s.credit}>{t.credits[sample ?? "unsure"]}</small>}
        </div>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={view.s === "done" ? `done${view.at}` : view.s === "work" ? "work" : view.s} ref={sheet} tabIndex={-1} className={s.sheet} aria-live="polite" initial={{ opacity: 0, y: 70 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24, transition: { duration: 0.16 } }} transition={{ type: "spring", stiffness: 260, damping: 30 }}>
            {view.s === "start" && <><h2>{t.start}</h2><p>{t.startNote}</p><Take camera={() => void openCamera()} file={() => file.current?.click()} /><small className={s.drop}>{t.drop}</small><small>{t.privacy}</small></>}
            {view.s === "camera" && <><h2>{t.aim}</h2><div className={s.acts}><Button big look="main" icon={Camera} onClick={capture}>{t.capture}</Button><Button big look="plain" icon={X} onClick={reset}>{t.shut}</Button></div><small>{t.privacy}</small></>}
            {view.s === "work" && <><ol className={s.steps}>{t.steps.map((x, i) => <li key={x} data-is={i < view.step ? "done" : i === view.step ? "now" : undefined}><i aria-hidden="true">{i < view.step && <Tickmark size={13} strokeWidth={3} />}</i>{x}</li>)}</ol><p>{t.wait}</p></>}
            {view.s === "wrong" && <><h2>{t.errors.title}</h2><Note tone="warn">{t.errors[view.why]}</Note><div className={s.acts}>{photo && (view.why === "busy" || view.why === "failed") && <Button big look="main" icon={RotateCcw} onClick={() => void readAs()}>{t.retry}</Button>}</div><Take camera={() => void openCamera()} file={() => file.current?.click()} quiet={!!photo && (view.why === "busy" || view.why === "failed")} /></>}
            {done && a && <>
              {done.sample && <Badge tone="info">{t.sample}</Badge>}
              {a.kind === "unclear" ? <><h2>{t.unclear.title}</h2><ul className={s.why}>{a.issues.map((i) => <li key={i}>{t.unclear[i]}</li>)}</ul><Take camera={() => void openCamera()} file={() => file.current?.click()} /></>
                : a.kind === "other" ? <><h2>{done.ask ? t.ask.title : t.other.title}</h2><p>{done.ask ? t.ask.note : t.other.note}</p><div className={s.kinds}>{KINDS.map((k) => <button key={k} type="button" onClick={() => void readAs(k)}><Tile big icon={k === "leaf" ? Leaf : k === "pesticide" ? Bug : Package} tint={k === "leaf" ? "green" : k === "pesticide" ? "amber" : "blue"} />{t.kinds[k]}</button>)}</div><Button look="plain" icon={RotateCcw} onClick={reset}>{t.again}</Button></>
                : <><Verdict a={a} sample={!!done.sample} /><div className={s.after}><Button look="plain" icon={RotateCcw} onClick={reset}>{t.again}</Button>{photo && <span>{t.wrong} {KINDS.filter((k) => k !== a.kind).map((k) => <button key={k} type="button" onClick={() => void readAs(k)}>{t.as[k]}</button>)}</span>}</div></>}
            </>}
          </motion.div>
        </AnimatePresence>
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
      </section>
      {a && (a.kind === "leaf" || a.kind === "pesticide" || a.kind === "fertilizer") && <Details a={a} when={live ? fill(t.when, { time: clock(live) }) : null} />}
      <div className={s.gap} />
      <Panel id="samples" title={t.samples} note={t.samplesNote}>
        <ul className={s.samples}>{ORDER.flatMap((id) => eyeSamples.filter((x) => x.id === id)).map((x) => (
          <li key={x.id}><button type="button" aria-pressed={sample === x.id} disabled={busy} onClick={() => void trySample(x.id)}><span>{PICTURE[x.id] ? (
            // eslint-disable-next-line @next/next/no-img-element -- small copies of the sample photos
            <img src={PICTURE[x.id]!.replace("/eye/", "/eye/small/")} alt="" loading="lazy" data-blur={x.id === "blurry" || undefined} />) : <Drawn id={x.id} small />}</span>{t.pictures[x.id]}</button></li>))}</ul>
      </Panel>
      {!done && <><div className={s.gap} /><Panel id="reads" title={t.reads.title}><ul className={s.reads}>{KINDS.map((k) => <li key={k}><Tile big icon={k === "leaf" ? Leaf : k === "pesticide" ? ScanEye : Package} tint={k === "leaf" ? "green" : k === "pesticide" ? "amber" : "blue"} /><div><strong>{t.reads[k][0]}</strong><p>{t.reads[k][1]}</p></div></li>)}</ul></Panel></>}
    </>
  );
}

function Take({ camera, file, quiet }: { camera: () => void; file: () => void; quiet?: boolean }) {
  const { d } = useI18n(), t = d.inside.supply.eye;
  return <div className={s.acts}><Button big look={quiet ? "soft" : "main"} icon={Camera} onClick={camera}>{t.take}</Button><Button big icon={ImageUp} onClick={file}>{t.choose}</Button></div>;
}

/** The sample packs are drawings: there is no free photo of a real pack to use. */
function Drawn({ id, small }: { id: string; small?: boolean }) {
  const { d } = useI18n(), pest = id === "pesticide", lines: Record<string, [string, string]> = { pesticide: ["Tricyclazole", "75% WP"], urea: ["46-0-0", "Urea 45 kg"], dap: ["18-46-0", "DAP 50 kg"] };
  return <span className={s.drawn} data-small={small || undefined} role="img" aria-label={d.inside.supply.eye.pictures[id]}><span data-pest={pest || undefined}><Sack still kind={pest ? "pouch" : "sack"} needG={26} line={1} haveG={26} /><b><strong>{lines[id]![0]}</strong>{lines[id]![1]}</b></span></span>;
}
