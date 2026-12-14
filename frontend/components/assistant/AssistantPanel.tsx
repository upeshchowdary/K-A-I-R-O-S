"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, CheckCircle2, ImagePlus, Plus, Send, Volume2, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { executeConfirmedProposal, runAssistantTurn } from "@/lib/assistant/executor";
import { useAssistant, type AssistantChatMessage } from "@/lib/assistant/store";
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
    id: "qp-profit",
    label: {
      en: "Calculate my Kharif 2026 actual profit and open Money",
      te: "ఖరీఫ్ 2026 అసలు లాభం లెక్కించి Money పేజీ తెరవండి",
      hi: "खरीफ 2026 का वास्तविक मुनाफ़ा निकालें और Money खोलें",
    },
  },
  {
    id: "qp-expense",
    label: {
      en: "Add ₹1,200 diesel expense for pump",
      te: "పంపు డీజిల్‌కు ₹1,200 ఖర్చు జోడించు",
      hi: "पंप डीज़ल के लिए ₹1,200 खर्च जोड़ें",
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

export function AssistantPanel({ compact = false }: { compact?: boolean }) {
  const { d, locale, setLocale } = useI18n();
  const pathname = usePathname() ?? "/app/today";
  const router = useRouter();

  const messages = useAssistant((s) => s.messages);
  const busy = useAssistant((s) => s.busy);
  const activeStatus = useAssistant((s) => s.activeStatus);
  const updateMessage = useAssistant((s) => s.updateMessage);
  const addMessage = useAssistant((s) => s.addMessage);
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

  const handleConfirm = (msg: AssistantChatMessage) => {
    if (!msg.confirmation || msg.confirmationStatus !== "pending") return;
    const res = executeConfirmedProposal(msg.confirmation);
    updateMessage(msg.id, { confirmationStatus: res.ok ? "confirmed" : "cancelled" });
    addMessage({
      id: `sys-${localIdRef.current++}`,
      who: "kairos",
      text: res.message,
      createdAt: new Date().toISOString(),
      state: res.ok ? "done" : "error",
      steps: [res.ok ? `Confirmed: ${msg.confirmation.title}` : "Confirmation failed"],
    });
  };

  const handleCancelConfirmation = (msg: AssistantChatMessage) => {
    if (!msg.confirmation || msg.confirmationStatus !== "pending") return;
    updateMessage(msg.id, { confirmationStatus: "cancelled" });
    addMessage({
      id: `sys-${localIdRef.current++}`,
      who: "kairos",
      text: "Cancelled — no changes were made.",
      createdAt: new Date().toISOString(),
      state: "done",
    });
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

        {messages.map((m) => (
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
                {activeStatus || "Understanding your request…"}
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
                {m.steps.map((s, idx) => (
                  <li key={`${m.id}-s-${idx}`}>
                    <CheckCircle2 aria-hidden width={13} height={13} />
                    <span>{s}</span>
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

            {m.who === "kairos" && m.confirmation && (
              <div className="ask-card" role="group" aria-label={m.confirmation.title}>
                <p className="label" style={{ margin: "0 0 4px" }}>{m.confirmation.title}</p>
                <p style={{ margin: "0 0 8px", fontSize: 14 }}>{m.confirmation.summary}</p>
                <dl className="mini-dl" style={{ margin: "0 0 10px" }}>
                  {m.confirmation.details.map((det) => (
                    <div key={det.label} style={{ display: "contents" }}>
                      <dt>{det.label}</dt>
                      <dd>{det.value}</dd>
                    </div>
                  ))}
                </dl>
                {m.confirmationStatus === "pending" ? (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <TactileButton variant="primary" size="sm" tactical onClick={() => handleConfirm(m)}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <Check aria-hidden width={14} />Confirm & apply
                      </span>
                    </TactileButton>
                    <TactileButton variant="quiet" size="sm" onClick={() => handleCancelConfirmation(m)}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <X aria-hidden width={14} />{d.common.cancel}
                      </span>
                    </TactileButton>
                  </div>
                ) : (
                  <Status tone={m.confirmationStatus === "confirmed" ? "ok" : "none"}>
                    {m.confirmationStatus === "confirmed" ? "Confirmed & applied" : "Cancelled"}
                  </Status>
                )}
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
              </div>
            )}
          </div>
        ))}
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
        <label className="sr-only" htmlFor={compact ? "ask-drawer-input" : "ask-input"}>
          {d.ask.placeholder}
        </label>
        <textarea
          id={compact ? "ask-drawer-input" : "ask-input"}
          className="textarea"
          rows={compact ? 2 : 2}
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
