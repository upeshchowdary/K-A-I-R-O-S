import type { Viewport } from "next";
import { AppHeader } from "@/components/layout/AppHeader";
import { DemoStrip } from "@/components/layout/DemoStrip";
import { AssistantDrawer } from "@/components/assistant/AssistantDrawer";
import { WsRuntime } from "@/components/ws/WsRuntime";

export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <WsRuntime />
      <AppHeader />
      <DemoStrip />
      <main id="main" tabIndex={-1} className="ws-main">{children}</main>
      <AssistantDrawer />
    </>
  );
}
