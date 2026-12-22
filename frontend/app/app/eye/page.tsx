"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, ImageUp, RotateCcw, ScanEye, X } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useMotion } from "@/components/layout/Prefs";
import { Notice } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { AskKind, FertilizerView, LeafView, PesticideView, UnclearView } from "@/components/eye/EyeResult";
import { useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { eyeSamples, prepare, readPhoto, readSample, type Prepared } from "@/lib/data/eye";
import type { EyeKind, EyeReading } from "@/lib/eye/types";

const MAX_BYTES = 25 * 1024 * 1024;
type Stage = "quality" | "route" | "read";
type View =
  | { s: "idle" }
  | { s: "camera" }
  | { s: "working"; stage: Stage }
  | { s: "done"; reading: EyeReading; partial: boolean; sample: boolean }
  | { s: "error"; message: string };

export default function EyePage() {
  const { d, locale } = useI18n();
  const t = d.eye;
  const motion = useMotion();
  const [view, setView] = useState<View>({ s: "idle" });
  const [photo, setPhoto] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const prepared = useRef<Prepared | null>(null);
  const job = useRef(0); // a newer photo always wins over a slower older one
  const fileIn = useRef<HTMLInputElement>(null);
  const camIn = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const answerRef = useRef<HTMLDivElement>(null);

  const stopCamera = useCallback(() => { stream.current?.getTracks().forEach((x) => x.stop()); stream.current = null; }, []);
  useEffect(() => () => { stopCamera(); if (photo) URL.revokeObjectURL(photo); }, [stopCamera, photo]);

  const finish = (id: number, r: Awaited<ReturnType<typeof readPhoto>>) => {
    if (id !== job.current) return;
    if (!r.data) { setView({ s: "error", message: r.uncertainty?.en === "busy" ? t.errors.busy : t.errors.failed }); return; }
    setView({ s: "done", reading: r.data, partial: r.status === "partial", sample: r.source?.id !== "eye-live" });
    requestAnimationFrame(() => answerRef.current?.focus({ preventScroll: false }));
  };

  const handle = async (file: Blob | undefined) => {
    if (!file) return;
    stopCamera();
    if (file.size > MAX_BYTES) { setView({ s: "error", message: t.errors.size }); return; }
    if (file.type && !file.type.startsWith("image/")) { setView({ s: "error", message: t.errors.type }); return; }
    const id = ++job.current;
    setView({ s: "working", stage: "quality" });
    try {
      const p = await prepare(file);
      if (id !== job.current) { URL.revokeObjectURL(p.previewUrl); return; }
      prepared.current = p;
      setPhoto((old) => { if (old) URL.revokeObjectURL(old); return p.previewUrl; });
      setView({ s: "working", stage: p.quality.ok ? "route" : "read" });
      finish(id, await readPhoto(p));
    } catch (e) {
      if (id === job.current) setView({ s: "error", message: (e as Error).message === "decode" ? t.errors.decode : t.errors.failed });
    }
  };

  const readAs = async (kind: EyeKind) => {
    const p = prepared.current;
    if (!p) return;
    const id = ++job.current;
    setView({ s: "working", stage: "read" });
    try { finish(id, await readPhoto(p, kind)); } catch { if (id === job.current) setView({ s: "error", message: t.errors.failed }); }
  };

  const sample = async (sid: string) => {
    stopCamera();
    const id = ++job.current;
    prepared.current = null;
    setPhoto((old) => { if (old) URL.revokeObjectURL(old); return null; });
    setView({ s: "working", stage: "route" });
    finish(id, await readSample(sid));
  };

  const openCamera = async () => {
    // phones: the system camera (focus, HDR, flash control); desktops: a live view in the frame
    if (window.matchMedia("(pointer: coarse)").matches || !navigator.mediaDevices?.getUserMedia) { camIn.current?.click(); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } }, audio: false });
      stream.current = s;
      setView({ s: "camera" });
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = s; void video.current.play(); } });
    } catch {
      setView({ s: "error", message: t.noCamera });
    }
  };

  const capture = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    c.toBlob((b) => void handle(b ?? undefined), "image/jpeg", 0.92);
  };

  const reset = () => {
    job.current++;
    stopCamera();
    prepared.current = null;
    setPhoto((old) => { if (old) URL.revokeObjectURL(old); return null; });
    setView({ s: "idle" });
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f) { e.preventDefault(); void handle(f); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const working = view.s === "working";
  const stages: Stage[] = ["quality", "route", "read"];
  const stageIdx = working ? stages.indexOf(view.stage) : view.s === "done" ? 3 : -1;
  const reading = view.s === "done" ? view.reading : null;
  const partial = view.s === "done" && view.partial;
  const isSample = view.s === "done" && view.sample;
  const kind = reading?.answer.kind;

  return (
    <>
      <PageHeader />
      <div className="wrap eye" data-motion={motion}>
        <section
          className="eye-lens"
          data-drag={drag || undefined}
          data-has={photo || view.s === "camera" ? true : undefined}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); void handle(e.dataTransfer.files[0]); }}
          aria-label={t.camera}
        >
          <div className="eye-frame" aria-busy={working}>
            <span className="eye-corner" data-c="tl" aria-hidden /><span className="eye-corner" data-c="tr" aria-hidden />
            <span className="eye-corner" data-c="bl" aria-hidden /><span className="eye-corner" data-c="br" aria-hidden />
            {view.s === "camera" ? (
              <video ref={video} className="eye-media" playsInline muted />
            ) : photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- a local object URL, not an optimisable asset
              <img src={photo} alt="" className="eye-media" />
            ) : (
              <div className="eye-empty">
                <ScanEye aria-hidden className="eye-empty-ico" />
                <p>{t.hint}</p>
                <p className="meta">{t.drop}</p>
              </div>
            )}
            {working && motion !== "off" && <span className="eye-scan" aria-hidden />}
          </div>

          <div className="eye-actions">
            {view.s === "camera" ? (
              <>
                <TactileButton variant="primary" onClick={capture}><span className="ib"><Camera aria-hidden width={18} />{t.capture}</span></TactileButton>
                <TactileButton variant="quiet" onClick={reset}><span className="ib"><X aria-hidden width={18} />{t.closeCamera}</span></TactileButton>
              </>
            ) : view.s === "done" || view.s === "error" ? (
              <TactileButton variant="primary" onClick={() => { reset(); void openCamera(); }}><span className="ib"><RotateCcw aria-hidden width={18} />{t.again}</span></TactileButton>
            ) : (
              <>
                <TactileButton variant="primary" disabled={working} onClick={() => void openCamera()}><span className="ib"><Camera aria-hidden width={18} />{t.take}</span></TactileButton>
                <TactileButton variant="secondary" disabled={working} onClick={() => fileIn.current?.click()}><span className="ib"><ImageUp aria-hidden width={18} />{t.upload}</span></TactileButton>
              </>
            )}
            <input ref={fileIn} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { void handle(e.target.files?.[0]); e.target.value = ""; }} />
            <input ref={camIn} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { void handle(e.target.files?.[0]); e.target.value = ""; }} />
          </div>

          {(working || view.s === "done") && (
            <ol className="eye-stages" aria-label={t.stages.read}>
              {stages.map((s, i) => (
                <li key={s} data-state={i < stageIdx ? "done" : i === stageIdx ? "now" : "next"}>
                  <span className="eye-dot" aria-hidden>{i < stageIdx && <Check width={12} />}</span>{t.stages[s]}
                </li>
              ))}
            </ol>
          )}

          {view.s === "idle" && (
            <div className="eye-samples">
              <p className="meta">{t.samples}</p>
              <ul>{eyeSamples.map((s) => <li key={s.id}><button type="button" className="chip" onClick={() => void sample(s.id)}>{lt(s.title, locale)}</button></li>)}</ul>
            </div>
          )}
          <p className="meta eye-privacy">{t.privacy}</p>
        </section>

        <div className="eye-answer" ref={answerRef} tabIndex={-1} aria-live="polite">
          {(view.s === "idle" || view.s === "camera") && (
            <section className="eye-card eye-reads" aria-labelledby="eye-reads">
              <h2 id="eye-reads" className="eye-h eye-h-sm">{t.reads.title}</h2>
              <ul>
                {(["leaf", "pesticide", "fertilizer"] as const).map((k, i) => (
                  <li key={k}><span className="eye-num tnum" aria-hidden>{i + 1}</span><div><h3>{t.reads[k].t}</h3><p>{t.reads[k].b}</p></div></li>
                ))}
              </ul>
              <p className="meta">{t.reads.honest}</p>
            </section>
          )}
          {view.s === "error" && <Notice tone="bad" title={view.message} />}
          {reading && (
            <>
              {isSample && kind !== "unclear" && !partial && <p className="eye-banner">{t.sampleBanner}</p>}
              {reading.answer.kind === "leaf" && <LeafView r={reading.answer} />}
              {reading.answer.kind === "pesticide" && <PesticideView r={reading.answer} />}
              {reading.answer.kind === "fertilizer" && <FertilizerView r={reading.answer} />}
              {reading.answer.kind === "unclear" && <UnclearView issues={reading.answer.issues} />}
              {reading.answer.kind === "other" && (
                <AskKind onPick={(k) => void readAs(k)} title={partial ? t.ask.title : t.other.title} body={partial ? t.ask.body : t.other.body} />
              )}
              {photo && (kind === "leaf" || kind === "pesticide" || kind === "fertilizer") && (
                <div className="eye-wrong">
                  <span className="meta">{t.wrongKind}</span>
                  {(["leaf", "pesticide", "fertilizer"] as const).filter((k) => k !== kind).map((k) => (
                    <button key={k} type="button" className="chip" onClick={() => void readAs(k)}>{t.readAs[k]}</button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
