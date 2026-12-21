"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BookmarkCheck, Check, CheckCircle2, ImagePlus, Plus, RotateCcw, Send, Square, Volume2, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import {
  cancelActiveAssistantTurn,
  executeConfirmedProposal,
  executeUiActions,
  runAssistantTurn,
} from "@/lib/assistant/executor";
import { useAssistantMemory } from "@/lib/assistant/memory";
import { buildRouteUrl, isAllowedRoute } from "@/lib/assistant/registry";
import { useAssistant, type AssistantChatMessage } from "@/lib/assistant/store";
import { uiActionSchema, type ConfirmationProposal } from "@/lib/assistant/types";
import { VoiceControls } from "./VoiceControls";
import { voiceCommand } from "@/lib/api/client";
import { voiceSession } from "@/lib/voice/session";
import { voiceCrop } from "@/lib/voice/market";
import { Notice, Status } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";

const noSubscribe = () => () => {};

const QUICK_PROMPTS: { id: string; label: { en: string; te: string; hi: string } }[] = [
  {
    id: "qp-market",
    label: {
      en: "Check paddy prices in Guntur and show the highest-priced market",
      te: "గుంటూరులో వరి ధర చూపించి, అత్యధిక ధర ఉన్న మార్కెట్ చెప్పండి",
      hi: "गुंटूर में धान का भाव दिखाएँ और सबसे अधिक कीमत वाली मंडी बताएँ",
    },
  },
  {
    id: "qp-weather",
    label: {
      en: "Will it rain tomorrow in Vijayawada?",
      te: "రేపు విజయవాడలో వర్షం పడుతుందా?",
      hi: "क्या कल विजयवाड़ा में बारिश होगी?",
    },
  },
  {
    id: "qp-map",
    label: {
      en: "Show my East field on the map",
      te: "మ్యాప్‌లో నా తూర్పు పొలం చూపించు",
      hi: "मानचित्र पर मेरा पूर्वी खेत दिखाएँ",
    },
  },
  {
    id: "qp-multi",
    label: {
      en: "Check my Kharif 2026 actual profit, check live weather in Guntur, and open Money",
      te: "ఖరీఫ్ 2026 లాభం, గుంటూరు వాతావరణం చూపించి Money పేజీ తెరవండి",
      hi: "खरीफ 2026 मुनाफ़ा और गुंटूर मौसम जाँचकर Money खोलें",
    },
  },
  {
    id: "qp-multi-write",
    label: {
      en: "Add ₹1,200 diesel expense for pump and add a weeding task for East field due tomorrow",
      te: "పంపు డీజిల్‌కు ₹1,200 ఖర్చు మరియు తూర్పు పొలానికి రేపటి కలుపు పని జోడించు",
      hi: "पंप डीज़ल के लिए ₹1,200 खर्च और पूर्वी खेत के लिए कल का निराई कार्य जोड़ें",
    },
  },
  {
    id: "qp-explain",
    label: {
      en: "Explain this page",
      te: "ఈ పేజీని వివరించండి",
      hi: "इस पेज को समझाएँ",
    },
  },
];

function getMessageProposals(msg: AssistantChatMessage): ConfirmationProposal[] {
  if (msg.confirmations && msg.confirmations.length > 0) return msg.confirmations;
  return msg.confirmation ? [msg.confirmation] : [];
}

function getProposalStatus(msg: AssistantChatMessage, proposalId: string): "pending" | "confirmed" | "cancelled" {
  return msg.confirmationStatuses?.[proposalId] ?? msg.confirmationStatus ?? "pending";
}

export function AssistantPanel({ compact = false }: { compact?: boolean }) {
  const { d, locale, setLocale } = useI18n();
  const pathname = usePathname() ?? "/app/today";
  const router = useRouter();

  const messages = useAssistant((s) => s.messages);
  const busy = useAssistant((s) => s.busy);
  const activeStatus = useAssistant((s) => s.activeStatus);
  const addMessage = useAssistant((s) => s.addMessage);
  const setProposalStatus = useAssistant((s) => s.setProposalStatus);
  const clearChat = useAssistant((s) => s.clearChat);

  const [text, setText] = useState("");
  const [pendingAttachment, setPendingAttachment] = useState<{ kind: "photo" | "document"; name: string; previewUrl?: string } | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const blobUrlsRef = useRef<string[]>([]);
  const localIdRef = useRef(1);

  const localVoice = useSyncExternalStore(
    noSubscribe,
    () => typeof speechSynthesis !== "undefined" && speechSynthesis.getVoices().some((v) => v.localService),
    () => false,
  );

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length, busy]);

  useEffect(() => {
    const urls = blobUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const submitQuery = async (raw: string, attachmentOverride?: { kind: "photo" | "document"; name: string; previewUrl?: string }) => {
    const query = raw.trim();
    if (!query || busy) return;
    const att = attachmentOverride ?? pendingAttachment ?? undefined;
    setText("");
    setPendingAttachment(null);
    await runAssistantTurn({
      message: query,
      currentRoute: pathname,
      locale,
      router,
      setLocale,
      attachment: att,
    });
  };

  /**
   * One spoken turn. Quick read-only commands (open a page, a reported price) run on the
   * local fast path; everything else goes to the full assistant in voice mode, exactly as
   * if the reviewed text had been typed, so its writes still wait for an on-screen tap.
   */
  const voiceRun = async (query: string, onFollowUp?: (reply: string) => void, replyLocale: "en"|"te"|"hi"=locale): Promise<string | undefined> => {
    if (busy) return;
    const before = window.location.pathname + window.location.search;
    const previous = voiceSession.context(before);
    const signal = voiceSession.beginReport();
    const voiceRequest = { text: query, locale: replyLocale, currentRoute: pathname, prior: previous?.period, priorCrop: previous?.crop, pending:voiceSession.question(before) };
    const request=(planOnly:boolean)=>voiceCommand({...voiceRequest,planOnly},signal);
    const response=await request(true);
    if(!response.ok)throw new Error("Voice command failed");
    const result=await response.json();
    if(signal.aborted)return;
    if(result.handoff===true){
      voiceSession.clarify(before,undefined);
      // The full assistant can take several seconds: say so out loud instead of going silent.
      onFollowUp?.(replyLocale==="te"?"ఒక్క నిమిషం అండి, చూస్తున్నా.":"Give me a sec, checking.");
      await runAssistantTurn({ message: query, currentRoute: pathname, locale: replyLocale, router, setLocale, voice: true });
      const last=useAssistant.getState().messages.at(-1);
      return last?.who==="kairos"&&last.state!=="pending"&&last.text?last.text:undefined;
    }
    if(typeof result.reply!=="string")throw new Error("Invalid voice response");
    const actions=uiActionSchema.array().max(2).safeParse(result.uiActions??[]);
    if(!actions.success)throw new Error("Invalid voice action");
    let text=result.reply as string;
    let expected=before;
    const period=result.period==="today"||result.period==="yesterday"||result.period==="latest"?result.period:undefined;
    const crop=typeof result.crop==="string"?voiceCrop(result.crop):undefined;
    const push=(who:"you"|"kairos",content:string)=>addMessage({
      id:crypto.randomUUID(),who,text:content,ephemeral:true,createdAt:new Date().toISOString(),
    });
    const clarification=result.clarification;
    const requestedPeriod=clarification?.period;
    voiceSession.clarify(before,requestedPeriod==="today"||requestedPeriod==="yesterday"||requestedPeriod==="latest"
      ?{period:requestedPeriod,crop:typeof clarification.crop==="string"?voiceCrop(clarification.crop):undefined}
      :undefined);
    push("you",query);
    if(result.back===true){
      const target=voiceSession.back(before);
      if(target&&isAllowedRoute(target.split("?")[0]??""))router.push(target);
      else text=replyLocale==="te"?"వెనక్కి తీసుకెళ్లడానికి ఇటీవల ఏమీ ఓపెన్ చేయలేదండి.":"There's nothing I opened recently to go back from.";
    }else if(actions.data.length){
      const next=actions.data.find(a=>a.type==="navigate");
      if(next?.type==="navigate"&&isAllowedRoute(next.route)){
        expected=buildRouteUrl(next.route,next.query);
        voiceSession.apply(before,expected,period?{period,crop}:undefined);
      }
      executeUiActions(actions.data,router,pathname,setLocale);
    }
    push("kairos",text);
    if(period){
      void request(false).then(r=>r.ok?r.json():Promise.reject(new Error("Market report failed"))).then(report=>{
        const here=window.location.pathname+window.location.search;
        if(signal.aborted||(here!==before&&here!==expected)||typeof report?.reply!=="string")return;
        push("kairos",report.reply);
        onFollowUp?.(report.reply);
      }).catch(()=>{
        if(signal.aborted)return;
        const message=replyLocale==="te"?"మార్కెట్ రిపోర్ట్ తెరవలేకపోయానండి. ఏ రేటూ ఊహించి చెప్పను.":"I couldn't load the price report, so I won't guess a price.";
        push("kairos",message);
        onFollowUp?.(message);
      });
    }
    return text;
  };

  const handleFileChange = (file: File | undefined) => {
    if (!file) return;
    const isImage = file.type.startsWith("image/");
    const previewUrl = isImage ? URL.createObjectURL(file) : undefined;
    if (previewUrl) blobUrlsRef.current.push(previewUrl);
    const kind = isImage ? "photo" : "document";
    const att = { kind: kind as "photo" | "document", name: file.name.slice(0, 80), previewUrl };
    if (text.trim()) {
      setPendingAttachment(att);
    } else {
      void submitQuery(`Attached ${kind}: ${att.name}`, att);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const speak = (replyText: string) => {
    if (typeof speechSynthesis === "undefined") return;
    const voices = speechSynthesis.getVoices();
    const voice =
      voices.find((x) => x.localService && x.lang.toLowerCase().startsWith(locale)) ??
      voices.find((x) => x.localService);
    if (!voice) return;
    const u = new SpeechSynthesisUtterance(replyText);
    u.voice = voice;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  };

  const handleConfirmOne = (msg: AssistantChatMessage, proposal: ConfirmationProposal) => {
    if (getProposalStatus(msg, proposal.id) !== "pending") return;
    const res = executeConfirmedProposal(proposal);
    setProposalStatus(msg.id, proposal.id, res.ok ? "confirmed" : "cancelled");
    if (res.ok) {
      useAssistantMemory.getState().addEpisode(res.message, [proposal.operation], pathname);
    }
    addMessage({
      id: `sys-${localIdRef.current++}`,
      who: "kairos",
      text: res.message,
      createdAt: new Date().toISOString(),
      state: res.ok ? "done" : "error",
      steps: [res.ok ? `Confirmed: ${proposal.title}` : "Confirmation failed"],
    });
  };

  const handleCancelOne = (msg: AssistantChatMessage, proposal: ConfirmationProposal) => {
    if (getProposalStatus(msg, proposal.id) !== "pending") return;
    setProposalStatus(msg.id, proposal.id, "cancelled");
    addMessage({
      id: `sys-${localIdRef.current++}`,
      who: "kairos",
      text: `Cancelled "${proposal.title}" — no changes were made.`,
      createdAt: new Date().toISOString(),
      state: "done",
    });
  };

  const handleConfirmAll = (msg: AssistantChatMessage, pending: ConfirmationProposal[]) => {
    const outcomes: string[] = [];
    const ops: string[] = [];
    let anyFailed = false;
    for (const proposal of pending) {
      const res = executeConfirmedProposal(proposal);
      setProposalStatus(msg.id, proposal.id, res.ok ? "confirmed" : "cancelled");
      outcomes.push(res.message);
      if (res.ok) ops.push(proposal.operation);
      else anyFailed = true;
    }
    if (ops.length > 0) {
      useAssistantMemory.getState().addEpisode(outcomes.join(" | "), ops, pathname);
    }
    addMessage({
      id: `sys-${localIdRef.current++}`,
      who: "kairos",
      text: outcomes.join("\n"),
      createdAt: new Date().toISOString(),
      state: anyFailed ? "error" : "done",
      steps: ops.map((op) => `Confirmed: ${op}`),
    });
  };

  const handleCancelAll = (msg: AssistantChatMessage, pending: ConfirmationProposal[]) => {
    for (const proposal of pending) {
      setProposalStatus(msg.id, proposal.id, "cancelled");
    }
    addMessage({
      id: `sys-${localIdRef.current++}`,
      who: "kairos",
      text: `Cancelled ${pending.length} pending changes — nothing was saved.`,
      createdAt: new Date().toISOString(),
      state: "done",
    });
  };

  const retryFromMessage = (errorMsgIndex: number) => {
    if (busy) return;
    for (let i = errorMsgIndex - 1; i >= 0; i--) {
      const prev = messages[i];
      if (prev?.who === "you" && prev.text.trim()) {
        void submitQuery(prev.text);
        return;
      }
    }
  };

  return (
    <div className={compact ? "ask-panel ask-panel-compact" : "ask-panel"}>
      <div className="ask-log" role="log" aria-live="polite" aria-relevant="additions">
        {messages.length === 0 && (
          <div className="ask-empty">
            <p className="label">{d.ask.samples}</p>
            <div className="ask-chips">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  className="chip"
                  disabled={busy}
                  onClick={() => void submitQuery(q.label[locale])}
                >
                  {q.label[locale]}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, idx) => {
          const proposals = m.who === "kairos" ? getMessageProposals(m) : [];
          const pendingProposals = proposals.filter((p) => getProposalStatus(m, p.id) === "pending");
          const navLinks = (m.actions ?? [])
            .filter((a): a is Extract<typeof a, { type: "navigate" }> => a.type === "navigate" && isAllowedRoute(a.route))
            .map((a) => ({ label: a.label, href: buildRouteUrl(a.route, a.query) }));

          return (
            <div key={m.id} className="bubble" data-who={m.who}>
              <p className="bubble-who">{m.who === "you" ? d.ask.you : d.ask.kairos}</p>

              {m.attachmentUrl && (
                <figure style={{ margin: 0 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={m.attachmentUrl}
                    alt={m.attachmentName ?? "Attached image"}
                    style={{ maxHeight: 160, width: "auto", borderRadius: 10, border: "1px solid var(--border)" }}
                  />
                  {m.attachmentName && (
                    <figcaption className="meta" style={{ color: "inherit", opacity: 0.85, marginTop: 4 }}>
                      {m.attachmentName}
                    </figcaption>
                  )}
                </figure>
              )}
              {!m.attachmentUrl && m.attachmentName && (
                <p className="meta" style={{ color: "inherit", opacity: 0.85, margin: 0 }}>
                  Attachment: {m.attachmentName}
                </p>
              )}

              {m.state === "pending" ? (
                <p className="meta" role="status" style={{ margin: 0 }}>
                  {activeStatus || "Planning and running tools…"}
                </p>
              ) : m.emergency ? (
                <Notice tone="warn" title="Urgent safety escalation">
                  <p style={{ margin: 0 }}>{m.text}</p>
                </Notice>
              ) : (
                <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{m.text}</p>
              )}

              {m.who === "kairos" && m.state !== "pending" && m.steps && m.steps.length > 0 && (
                <ul className="ask-steps" aria-label="Execution steps">
                  {m.steps.map((s, sIdx) => (
                    <li key={`${m.id}-s-${sIdx}`}>
                      <CheckCircle2 aria-hidden width={13} height={13} />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              )}

              {m.who === "kairos" && m.memoryMutations && m.memoryMutations.length > 0 && (
                <ul className="ask-steps" aria-label="Memory updates">
                  {m.memoryMutations.map((mm, mmIdx) => (
                    <li key={`${m.id}-mm-${mmIdx}`}>
                      <BookmarkCheck aria-hidden width={13} height={13} />
                      <span>
                        {mm.action === "save" ? `Remembered: ${mm.text ?? mm.key}` : `Forgot: ${mm.key}`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {m.who === "kairos" && m.cards && m.cards.length > 0 && (
                <div className="stack" style={{ gap: 8 }}>
                  {m.cards.map((card, cIdx) => (
                    <div key={`${m.id}-c-${cIdx}`} className="ask-card">
                      <p className="label" style={{ margin: "0 0 2px" }}>{card.title}</p>
                      {card.subtitle && <p className="meta" style={{ margin: "0 0 8px" }}>{card.subtitle}</p>}
                      <dl className="mini-dl" style={{ margin: 0 }}>
                        {card.items.map((it, iIdx) => (
                          <div key={`${m.id}-ci-${iIdx}`} style={{ display: "contents" }}>
                            <dt>{it.label}</dt>
                            <dd className="num">{it.value}</dd>
                          </div>
                        ))}
                      </dl>
                      {card.links && card.links.length > 0 && (
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                          {card.links.map((lk) => (
                            <Link
                              key={lk.href + lk.label}
                              href={lk.href}
                              className={`btn btn-sm ${lk.variant === "primary" ? "btn-primary" : "btn-secondary"}`}
                            >
                              {lk.label}
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {proposals.length > 0 && (
                <div className="stack" style={{ gap: 8 }}>
                  {pendingProposals.length > 1 && (
                    <div className="ask-card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <span className="meta" style={{ margin: 0 }}>
                        {pendingProposals.length} changes waiting for confirmation
                      </span>
                      <div style={{ display: "flex", gap: 8 }}>
                        <TactileButton
                          variant="primary"
                          size="sm"
                          tactical
                          onClick={() => handleConfirmAll(m, pendingProposals)}
                        >
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                            <Check aria-hidden width={14} />Confirm all ({pendingProposals.length})
                          </span>
                        </TactileButton>
                        <TactileButton
                          variant="quiet"
                          size="sm"
                          onClick={() => handleCancelAll(m, pendingProposals)}
                        >
                          Cancel all
                        </TactileButton>
                      </div>
                    </div>
                  )}

                  {proposals.map((proposal) => {
                    const pStatus = getProposalStatus(m, proposal.id);
                    return (
                      <div key={proposal.id} className="ask-card" role="group" aria-label={proposal.title}>
                        <p className="label" style={{ margin: "0 0 4px" }}>{proposal.title}</p>
                        <p style={{ margin: "0 0 8px", fontSize: 14 }}>{proposal.summary}</p>
                        <dl className="mini-dl" style={{ margin: "0 0 10px" }}>
                          {proposal.details.map((det) => (
                            <div key={`${proposal.id}-${det.label}`} style={{ display: "contents" }}>
                              <dt>{det.label}</dt>
                              <dd>{det.value}</dd>
                            </div>
                          ))}
                        </dl>
                        {pStatus === "pending" ? (
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <TactileButton variant="primary" size="sm" tactical onClick={() => handleConfirmOne(m, proposal)}>
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                <Check aria-hidden width={14} />Confirm & apply
                              </span>
                            </TactileButton>
                            <TactileButton variant="quiet" size="sm" onClick={() => handleCancelOne(m, proposal)}>
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                <X aria-hidden width={14} />{d.common.cancel}
                              </span>
                            </TactileButton>
                          </div>
                        ) : (
                          <Status tone={pStatus === "confirmed" ? "ok" : "none"}>
                            {pStatus === "confirmed" ? "Confirmed & applied" : "Cancelled"}
                          </Status>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {m.who === "kairos" && m.state === "done" && (
                <div className="bubble-tools">
                  <TactileButton
                    variant="quiet"
                    size="sm"
                    disabled={!localVoice}
                    onClick={() => speak(m.text)}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <Volume2 aria-hidden width={14} />{d.ask.readAloud}
                    </span>
                  </TactileButton>
                  {navLinks.map((nl) => (
                    <Link key={`${m.id}-${nl.href}-${nl.label}`} href={nl.href} className="btn btn-quiet btn-sm">
                      {nl.label}
                    </Link>
                  ))}
                </div>
              )}

              {m.who === "kairos" && m.state === "error" && (
                <div className="bubble-tools">
                  <TactileButton variant="quiet" size="sm" disabled={busy} onClick={() => retryFromMessage(idx)}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <RotateCcw aria-hidden width={14} />Retry
                    </span>
                  </TactileButton>
                </div>
              )}
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      <form
        className="ask-composer"
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuery(text);
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.pdf"
          className="sr-only"
          aria-label="Attach photo or receipt"
          tabIndex={-1}
          onChange={(e) => handleFileChange(e.target.files?.[0])}
        />
        {pendingAttachment && (
          <div className="meta" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span>Attached: {pendingAttachment.name}</span>
            <button type="button" className="link-btn" onClick={() => setPendingAttachment(null)}>
              Remove
            </button>
          </div>
        )}
        <VoiceControls locale={locale} onRun={voiceRun} />
        <label className="sr-only" htmlFor={compact ? "ask-drawer-input" : "ask-input"}>
          {d.ask.placeholder}
        </label>
        <textarea
          id={compact ? "ask-drawer-input" : "ask-input"}
          className="textarea"
          rows={compact ? 2 : 3}
          value={text}
          placeholder={d.ask.placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submitQuery(text);
            }
          }}
        />
        <div className="ask-actions">
          <TactileButton variant="quiet" size="sm" onClick={() => fileInputRef.current?.click()}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <ImagePlus aria-hidden width={15} />Attach photo
            </span>
          </TactileButton>
          {compact && (
            <TactileButton
              variant="quiet"
              size="sm"
              disabled={busy}
              onClick={() => {
                clearChat();
                setText("");
                setPendingAttachment(null);
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Plus aria-hidden width={15} />{d.ask.newChat}
              </span>
            </TactileButton>
          )}
          <span style={{ flex: 1 }} />
          {busy && (
            <TactileButton
              variant="quiet"
              size="sm"
              onClick={() => {
                cancelActiveAssistantTurn();
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Square aria-hidden width={13} />{d.ask.stop}
              </span>
            </TactileButton>
          )}
          <TactileButton type="submit" variant="primary" tactical disabled={busy || !text.trim()}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Send aria-hidden width={15} />{busy ? d.common.working : d.ask.send}
            </span>
          </TactileButton>
        </div>
      </form>
    </div>
  );
}
