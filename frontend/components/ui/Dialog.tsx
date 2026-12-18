"use client";
import * as RD from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";

/**
 * Accessible dialog (focus trap, Escape, focus return via Radix).
 * variant "sheet": full-screen on phones / right-aligned panel on desktop — a content panel, never navigation.
 */
export function Dialog({
  open, onOpenChange, title, description, children, footer, variant = "modal", size = "md", initialFocus,
}: {
  open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; description?: ReactNode; children?: ReactNode;
  footer?: ReactNode; variant?: "modal" | "sheet"; size?: "sm" | "md" | "lg"; initialFocus?: () => HTMLElement | null;
}) {
  const { d } = useI18n();
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="dlg-ov" />
        <RD.Content className={`dlg dlg-${variant} dlg-${size}`}
          onOpenAutoFocus={(e) => { const el = initialFocus?.(); if (el) { e.preventDefault(); el.focus(); } }}>
          <div className="dlg-head">
            <RD.Title className="dlg-title">{title}</RD.Title>
            <RD.Close className="icon-btn dlg-x" aria-label={d.common.close}><X aria-hidden /></RD.Close>
          </div>
          {description ? <RD.Description className="dlg-desc">{description}</RD.Description> : <RD.Description className="sr-only">{typeof title === "string" ? title : ""}</RD.Description>}
          <div className="dlg-body">{children}</div>
          {footer && <div className="dlg-foot">{footer}</div>}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
