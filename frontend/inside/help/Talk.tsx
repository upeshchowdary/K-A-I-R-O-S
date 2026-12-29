"use client";
/** The conversation and the place to write. The page shows it large, the panel on every other page shows the same one small. */
import { ArrowUp, Camera, ChevronDown, Phone as PhoneIcon, RotateCcw, Square, TriangleAlert, Volume2, X } from "lucide-react";
import Link from "@/inside/Link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { Button, ButtonLink, Facts, say } from "@/inside/kit";
import { cancelActiveAssistantTurn, runAssistantTurn } from "@/lib/assistant/executor";
import { useAssistantMemory } from "@/lib/assistant/memory";
import { buildRouteUrl, isAllowedRoute } from "@/lib/assistant/registry";
import { useAssistant, type AssistantChatMessage } from "@/lib/assistant/store";
import { formatShort } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { fill } from "../words";
import { CallButton } from "./CallBar";
import { Slips } from "./Slip";
import s from "./ask.module.css";

/** The service writes days as 2026-12-24, joins words with dots and uses its own short names; people do not. The figures and the sense stay as they are. */
export const neat = (x: string) => x
  .replace(/\b\d{4}-\d{2}-\d{2}\b/g, (day) => formatShort(day)).replace(/₹\d{1,3}(?: \d{2,3})+/g, (n) => n.replaceAll(" ", ",")).replace(/(\d) [–—] (?=₹?\d)/g, "$1 to ").replace(/\s+[·—–]\s+/g, ", ").replace(/ \([A-Z_]{4,}\)/g, "")
  .replace(/\b(?:click|tap|press) (["\u201c']?)Confirm(["\u201d']?)/gi, "press Yes").replace(/\bAGMARKNET\/DMI\b/g, "government mandi report").replace(/\bNDVI\b/g, "greenness").replace(/\bNDMI\b/g, "water in the leaves").replace(/\b(\d+) field\(s\)/g, (_, n: string) => `${n} ${n === "1" ? "field" : "fields"}`).replace(/(\d) ac\b/g, "$1 acres");

/** A thin row of ears: still while nothing happens, moving while the answer is looked up or read out. */
export const Row = ({ on, n = 36 }: { on: boolean; n?: number }) => <span className={s.row} data-on={on || undefined} aria-hidden="true">{Array.from({ length: n }, (_, i) => <i key={i} style={{ "--i": i } as CSSProperties} />)}</span>;

const voices = { on: (f: () => void) => { if (typeof speechSynthesis === "undefined") return () => {}; speechSynthesis.addEventListener("voiceschanged", f); return () => speechSynthesis.removeEventListener("voiceschanged", f); }, any: () => typeof speechSynthesis !== "undefined" && speechSynthesis.getVoices().some((v) => v.localService) };
/** Reads out with a voice that lives on this device. Without one the button is not there: no words are sent away to be spoken. */
function useReader() {
  const can = useSyncExternalStore(voices.on, voices.any, () => false);
  const [at, setAt] = useState<string | null>(null);
  // left by a link or by closing the page: some browsers read on after either
  useEffect(() => { const hush = () => { if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel(); }; addEventListener("pagehide", hush); return () => { removeEventListener("pagehide", hush); hush(); }; }, []);
  const read = (id: string, text: string) => {
    speechSynthesis.cancel();
    if (at === id) { setAt(null); return; }
    const lang = /[\u0C00-\u0C7F]/.test(text) ? "te" : "en", all = speechSynthesis.getVoices().filter((v) => v.localService);
    const u = new SpeechSynthesisUtterance(text.replace(/₹([\d,]+)/g, "$1 rupees"));
    u.voice = all.find((v) => v.lang.toLowerCase() === `${lang}-in`) ?? all.find((v) => v.lang.toLowerCase().startsWith(lang)) ?? all[0]!;
    u.onend = u.onerror = () => setAt((x) => (x === id ? null : x));
    setAt(id); speechSynthesis.speak(u);
  };
  return { can, at, read };
}

/** Plain lines, with the lines that start with a dash as a list. */
function Words({ text }: { text: string }) {
  const parts: ReactNode[] = []; let list: string[] = [];
  const close = () => { if (list.length) { const items = list; parts.push(<ul key={parts.length}>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>); list = []; } };
  for (const line of neat(text).split("\n")) { const m = /^\s*(?:[-•*]|\d+[.)])\s+(.*)$/.exec(line); if (m) list.push(m[1]!); else { close(); if (line.trim()) parts.push(<p key={parts.length}>{line.trim()}</p>); } }
  close();
  return <div className={s.words}>{parts}</div>;
}

function Reply({ m, again, reader, route }: { m: AssistantChatMessage; again?: () => void; reader: ReturnType<typeof useReader>; route: string }) {
  const { d } = useI18n();
  const t = d.inside.help.ask;
  const forget = useAssistantMemory((x) => x.removeFact);
  const status = useAssistant((x) => x.activeStatus);
  if (m.state === "pending") return <div className={s.wait} role="status"><Row on /><p>{status || t.working}</p></div>;
  const links = [...new Map((m.actions ?? []).flatMap((a) => (a.type === "navigate" && isAllowedRoute(a.route) ? [[buildRouteUrl(a.route, a.query), a.label] as const] : [])))].map(([href, label]) => ({ href, label: label.replace(/^Opened /, "Open ") })).filter((l) => l.href.split("?")[0] !== route); // no way to the page that is already open
  const own = m.id.startsWith("sys-"); // what this page itself says after a yes or a no
  const steps = m.emergency ? [] : (m.steps ?? []).filter((x) => x !== t.say.stoppedStep && x !== t.say.failedStep);
  const looked = steps.some((x) => !/^Open(?:ed)? /.test(x)); // that a page was opened is plain to see
  return (
    <>
      {m.emergency
        ? <div className={s.danger} role="alert"><h3><TriangleAlert size={22} aria-hidden="true" />{t.emergency}</h3><Words text={m.text} /><div><a href="tel:108"><PhoneIcon size={18} aria-hidden="true" />{t.call108}</a><a href="tel:112"><PhoneIcon size={18} aria-hidden="true" />{t.call112}</a></div></div>
        : <Words text={m.text} />}
      {m.cards?.map((c, i) => <section key={i} className={s.card} aria-label={neat(c.title)}><strong>{neat(c.title)}</strong>{c.subtitle && <small>{neat(c.subtitle)}</small>}<Facts rows={c.items.map((x) => [neat(x.label), neat(x.value)])} />{c.links?.length ? <p className={s.go}>{c.links.map((l) => <ButtonLink key={l.href + l.label} href={l.href} look={l.variant === "primary" ? "main" : "soft"}>{neat(l.label)}</ButtonLink>)}</p> : null}</section>)}
      <Slips m={m} route={route} />
      {m.memoryMutations?.map((x, i) => <p key={i} className={s.kept}>{fill(x.action === "save" ? t.remembered : t.forgot, { text: x.text ?? x.key.replaceAll("_", " ") })}{x.action === "save" && <Button look="plain" onClick={() => { forget(x.key); say(fill(t.forgot, { text: x.text ?? x.key })); }}>{t.forget}</Button>}</p>)}
      {looked && <details className={s.steps}><summary>{steps.length === 1 ? t.steps : fill(t.stepsN, { n: steps.length })}<ChevronDown size={15} aria-hidden="true" /></summary><ul>{steps.map((x) => <li key={x}>{neat(x)}</li>)}</ul></details>}
      <div className={s.tools}>
        {m.state === "done" && !own && m.text && reader.can && <Button look="plain" icon={reader.at === m.id ? Square : Volume2} aria-pressed={reader.at === m.id} onClick={() => reader.read(m.id, neat(m.text))}>{reader.at === m.id ? t.quiet : t.read}</Button>}
        {reader.at === m.id && <Row on n={12} />}
        {m.state === "error" && !own && again && <Button icon={RotateCcw} onClick={again}>{t.again}</Button>}
        {links.map((l) => <ButtonLink key={l.href} href={l.href} look="plain">{l.label}</ButtonLink>)}
      </div>
    </>
  );
}

// eslint-disable-next-line @next/next/no-img-element -- a small picture made on this phone
const Thumb = ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />;

/** A small picture that can live with the conversation; the photo itself never leaves the phone. */
async function small(file: File): Promise<string | undefined> {
  try {
    const pic = await createImageBitmap(file), by = Math.min(1, 360 / Math.max(pic.width, pic.height)), c = document.createElement("canvas");
    c.width = Math.round(pic.width * by); c.height = Math.round(pic.height * by); c.getContext("2d")!.drawImage(pic, 0, 0, c.width, c.height); pic.close();
    return c.toDataURL("image/jpeg", 0.75);
  } catch { return undefined; }
}

export function useSend() {
  const { locale, setLocale } = useI18n();
  const router = useRouter();
  const route = usePathname() ?? "/app/ask";
  const send = useCallback((message: string, attachment?: { kind: "photo"; name: string; previewUrl?: string }) => void runAssistantTurn({ message, currentRoute: route, locale, router, setLocale, attachment }), [route, locale, router, setLocale]);
  return { send, route };
}

export function Talk({ compact, empty }: { compact?: boolean; empty?: ReactNode }) {
  const { d } = useI18n();
  const t = d.inside.help.ask;
  const { send, route } = useSend();
  const messages = useAssistant((x) => x.messages);
  const busy = useAssistant((x) => x.busy);
  const reader = useReader();
  const text = useAssistant((x) => x.draft), setText = useAssistant((x) => x.setDraft), follow = useAssistant((x) => x.setDrawerOpen);
  const [photo, setPhoto] = useState<{ kind: "photo"; name: string; previewUrl?: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const seen = useRef(0);
  const log = useRef<HTMLDivElement>(null);
  const go = (raw: string) => {
    const words = raw.trim() || (photo ? fill(t.photoSent, { name: photo.name }) : "");
    if (!words || busy) return;
    send(words, photo ?? undefined); setText(""); setPhoto(null);
  };
  // a new question moves to the top of the view, so its answer has room to be read
  useEffect(() => {
    const n = messages.length, first = seen.current === 0;
    if (!n || n === seen.current) { seen.current = n; return; }
    seen.current = n;
    const all = log.current?.querySelectorAll<HTMLElement>("[data-who]"), last = all?.[all.length - 1], question = all ? [...all].findLast((x) => x.dataset.who === "you") : undefined;
    const target = question && all && [...all].indexOf(question) >= all.length - 2 ? question : last;
    target?.scrollIntoView({ block: target === question ? "start" : "nearest", behavior: first || matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [messages.length]);
  const retry = (i: number) => { const q = messages.slice(0, i).findLast((m) => m.who === "you" && m.text.trim()); return q ? () => { if (!busy) send(q.text); } : undefined; };
  const id = compact ? "ask-small" : "ask-input";
  return (
    <div className={s.talk} data-compact={compact || undefined}>
      <div ref={log} onClick={(e) => { const to = (e.target as Element).closest("a[href^='/app/']")?.getAttribute("href"); if (to && !to.startsWith("/app/ask")) follow(true); /* a page opened from an answer keeps the talk beside it */ }} className={s.log} role="log" aria-live="polite" aria-relevant="additions" aria-label={t.page}>
        {messages.length === 0 && empty}
        {messages.map((m, i) => (
          <article key={m.id} className={s.said} data-who={m.who} data-state={m.state} aria-label={m.who === "you" ? t.you : t.kairos}>
            {m.who === "you"
              ? <>{m.attachmentUrl && !m.attachmentUrl.startsWith("blob:") && <Thumb src={m.attachmentUrl} alt={m.attachmentName ?? ""} />}<p>{m.text}</p></>
              : <Reply m={m} again={retry(i)} reader={reader} route={route} />}
          </article>
        ))}
        {!busy && messages.at(-1)?.who === "you" && <p className={s.lost}>{t.lost} <Button icon={RotateCcw} onClick={() => send(messages.at(-1)!.text)}>{t.again}</Button></p>}
      </div>
      <form className={s.write} onSubmit={(e) => { e.preventDefault(); go(text); }}>
        {photo && <div className={s.photo}>{photo.previewUrl && <Thumb src={photo.previewUrl} alt="" />}<p>{t.photoNote} <Link href="/app/eye">{t.openEye}</Link></p><button type="button" aria-label={t.remove} onClick={() => setPhoto(null)}><X size={18} aria-hidden="true" /></button></div>}
        <label className="sr" htmlFor={id}>{t.placeholder}</label>
        <div className={s.line}>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void small(f).then((previewUrl) => setPhoto({ kind: "photo", name: f.name.slice(0, 80), previewUrl })); }} />
          <button type="button" className={s.round} aria-label={t.attach} title={t.attach} onClick={() => file.current?.click()}><Camera size={20} aria-hidden="true" /></button>
          <textarea id={id} rows={1} value={text} maxLength={2000} placeholder={t.placeholder} enterKeyHint="send" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go(text); } }} />
          <CallButton round />
          {busy ? <button type="button" className={s.send} aria-label={t.stop} title={t.stop} onClick={() => cancelActiveAssistantTurn()}><Square size={16} fill="currentColor" aria-hidden="true" /></button> : <button type="submit" className={s.send} aria-label={t.send} title={t.send} disabled={!text.trim() && !photo}><ArrowUp size={21} strokeWidth={2.4} aria-hidden="true" /></button>}
        </div>
      </form>
    </div>
  );
}
