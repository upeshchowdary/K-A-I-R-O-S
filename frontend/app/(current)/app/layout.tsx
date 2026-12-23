import type { Viewport } from "next";
import { AppHeader } from "@/components/layout/AppHeader";
import { AssistantDrawer } from "@/components/assistant/AssistantDrawer";
import { CallBar } from "@/components/assistant/VoiceCall";
import { Suspense } from "react";
import { WsRuntime } from "@/components/ws/WsRuntime";
import { WsGround } from "@/components/ws/WsGround";
import { RouteProgress } from "@/components/ws/RouteProgress";

export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <WsRuntime />
      <WsGround />
      <Suspense fallback={null}><RouteProgress /></Suspense>
      <AppHeader />
      <main id="main" tabIndex={-1} className="ws-main">{children}</main>
      <AssistantDrawer />
      <CallBar />
    </>
  );
}
