import { AppHeader } from "@/components/layout/AppHeader";
import { DemoStrip } from "@/components/layout/DemoStrip";
import { AssistantDrawer } from "@/components/assistant/AssistantDrawer";

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AppHeader />
      <DemoStrip />
      <main id="main" tabIndex={-1} className="ws-main">{children}</main>
      <AssistantDrawer />
    </>
  );
}
