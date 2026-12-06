"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import {
  AlertTriangle, Ban, CheckCircle2, CircleDashed, CircleHelp, Clock3, CloudOff, FileSearch, Info, XCircle, type LucideIcon,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { formatMoney, formatDate, formatDateTime, ageDays, type Paise } from "@/lib/format";
import { lt, type SourceRef, type LText } from "@/lib/demo/types";
import { Dialog } from "./Dialog";

export type Tone = "ok" | "warn" | "bad" | "info" | "none";
const TONE_ICON: Record<Tone, LucideIcon> = { ok: CheckCircle2, warn: AlertTriangle, bad: XCircle, info: Info, none: CircleDashed };

/** Status chip: always icon + text (never colour alone). */
export function Status({ tone, children, icon }: { tone: Tone; children: ReactNode; icon?: LucideIcon }) {
  const I = icon ?? TONE_ICON[tone];
  return <span className={`status status-${tone}`}><I aria-hidden />{children}</span>;
}

export const ICONS = { stale: Clock3, cloudy: CloudOff, insufficient: CircleHelp, blocked: Ban, unknown: CircleHelp };

export function Money({ value, signed, exact, className }: { value: Paise | null | undefined; signed?: boolean; exact?: boolean; className?: string }) {
  const { locale } = useI18n();
  return <span className={`num ${className ?? ""}`}>{formatMoney(value, locale, { signed, exact })}</span>;
}

/** "As of 6 Dec 2026" + stale flag when older than `staleAfter` days. */
export function Freshness({ asOf, staleAfter = 3, withTime }: { asOf: string; staleAfter?: number; withTime?: boolean }) {
  const { d, locale } = useI18n();
  const old = ageDays(asOf) > staleAfter;
  return (
    <span className="meta" style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <span>{d.common.asOf} {withTime ? formatDateTime(asOf, locale) : formatDate(asOf, locale)}</span>
      {old && <Status tone="warn" icon={Clock3}>{d.status.stale}</Status>}
    </span>
  );
}

/** Source control adjacent to a number; opens an evidence drawer (overlay type 7). */
export function Evidence({ source, children, extra, label }: { source: SourceRef; children?: ReactNode; extra?: ReactNode; label?: string }) {
  const { d, locale } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="ev-btn" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <FileSearch aria-hidden /> {label ?? `${d.common.source}: ${lt(source.name, locale)}`}
      </button>
      <Dialog open={open} onOpenChange={setOpen} variant="sheet" title={d.common.evidence} description={lt(source.name, locale)}>
        <dl className="ev-dl">
          <dt>{d.common.source}</dt><dd>{lt(source.name, locale)}</dd>
          <dt>{d.status.demo}</dt><dd>{d.common.demoBadge}</dd>
          {source.note && (<><dt>{d.common.showDetails}</dt><dd>{lt(source.note, locale)}</dd></>)}
          {source.url && (<><dt>URL</dt><dd><a className="link" href={source.url} target="_blank" rel="noopener noreferrer">{source.url}</a></dd></>)}
        </dl>
        {children}
        {extra}
      </Dialog>
    </>
  );
}

export function Notice({ tone, title, children, action }: { tone: Tone; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const I = TONE_ICON[tone];
  return (
    <div className={`notice notice-${tone}`} role={tone === "bad" ? "alert" : "status"}>
      <I aria-hidden className="notice-ico" />
      <div style={{ flex: 1, minWidth: 0 }}>
        <p className="notice-title">{title}</p>
        {children && <div className="notice-body">{children}</div>}
      </div>
      {action && <div className="notice-act">{action}</div>}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <CircleDashed aria-hidden />
      <p className="empty-t">{title}</p>
      {body && <p className="meta">{body}</p>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  );
}

export function SectionHead({ title, id, action, sub }: { title: string; id?: string; action?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="sh">
      <div><h2 id={id} className="sh-t">{title}</h2>{sub && <p className="meta" style={{ margin: "2px 0 0" }}>{sub}</p>}</div>
      {action}
    </div>
  );
}

/** Explicit disabled control with a visible reason + path to resolve (never a dead button). */
export function DisabledReason({ id, children, fix }: { id: string; children: ReactNode; fix?: { href: string; label: string } }) {
  const { d } = useI18n();
  return (
    <p id={id} className="meta disabled-reason">
      <Ban aria-hidden width={14} height={14} /> <span>{d.common.disabledBecause} {children}</span>
      {fix && <> <Link className="link" href={fix.href}>{fix.label}</Link></>}
    </p>
  );
}

export const L = ({ t }: { t: LText | string | undefined }) => {
  const { locale } = useI18n();
  return <>{lt(t, locale)}</>;
};
