"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Maximize2, MessageCircle, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { matchRoute, type RouteId } from "@/lib/route-map";
import { useAssistant } from "@/lib/assistant/store";
import { AssistantPanel } from "./AssistantPanel";

export function AssistantDrawer() {
  const pathname = usePathname() ?? "";
  const { d } = useI18n();
  const open = useAssistant((s) => s.drawerOpen);
  const setOpen = useAssistant((s) => s.setDrawerOpen);
  const msgCount = useAssistant((s) => s.messages.length);
  const busy = useAssistant((s) => s.busy);
  const route = matchRoute(pathname);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  // On /app/ask itself, the full-page view is already open.
  if (pathname === "/app/ask") return null;

  return (
    <>
      {!open && (
        <button
          type="button"
          className="kairos-fab"
          aria-label={d.nav.ask}
          aria-expanded={false}
          onClick={() => setOpen(true)}
        >
          <MessageCircle aria-hidden width={18} height={18} />
          <span>{d.nav.ask}</span>
          {msgCount > 0 && <span className="kairos-fab-count num">{msgCount}</span>}
        </button>
      )}

      {open && (
        <aside
          className="kairos-drawer surface"
          role="complementary"
          aria-label={d.routes.ask.title}
        >
          <header className="kairos-drawer-head">
            <div>
              <p className="label" style={{ margin: 0 }}>{d.routes.ask.title}</p>
              <p className="meta" style={{ margin: 0 }}>
                {busy ? "Working…" : (route ? d.routes[route.def.id as RouteId].title : "")}
              </p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <Link
                href="/app/ask"
                className="icon-btn"
                title="Open full page"
                aria-label="Open full Ask KAIROS page"
                onClick={() => setOpen(false)}
              >
                <Maximize2 aria-hidden width={16} height={16} />
              </Link>
              <button
                type="button"
                className="icon-btn"
                aria-label={d.common.close}
                onClick={() => setOpen(false)}
              >
                <X aria-hidden width={18} height={18} />
              </button>
            </div>
          </header>
          <AssistantPanel compact />
        </aside>
      )}
    </>
  );
}
