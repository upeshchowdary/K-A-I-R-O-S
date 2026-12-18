import type { Viewport } from "next";
import { AppHeader } from "@/components/layout/AppHeader";
import { DemoStrip } from "@/components/layout/DemoStrip";
import { AssistantDrawer } from "@/components/assistant/AssistantDrawer";
import { Suspense } from "react";
import { WsRuntime } from "@/components/ws/WsRuntime";
import { RouteProgress } from "@/components/ws/RouteProgress";

export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <WsRuntime />
      <Suspense fallback={null}><RouteProgress /></Suspense>
      <AppHeader />
      <DemoStrip />
      <main id="main" tabIndex={-1} className="ws-main">{children}</main>
      <AssistantDrawer />
    </>
  );
}
