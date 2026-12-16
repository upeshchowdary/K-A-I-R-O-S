import type { Viewport } from "next";
import "@fontsource-variable/anek-latin/wdth.css";
import { AppHeader } from "@/components/layout/AppHeader";
import { DemoStrip } from "@/components/layout/DemoStrip";
import { AssistantDrawer } from "@/components/assistant/AssistantDrawer";
import { WsRuntime } from "@/components/ws/WsRuntime";
import { ClothGround } from "@/components/ws/ClothGround";

export const viewport: Viewport = { themeColor: "#131a4e", width: "device-width", initialScale: 1 };

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <WsRuntime />
      <ClothGround />
      <AppHeader />
      <DemoStrip />
      <main id="main" tabIndex={-1} className="ws-main">{children}</main>
      <AssistantDrawer />
    </>
  );
}
