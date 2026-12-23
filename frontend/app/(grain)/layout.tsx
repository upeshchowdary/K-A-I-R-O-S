import type { Metadata, Viewport } from "next";
import "@fontsource-variable/archivo/wdth.css";
import "@/grain/styles/base.css";

export const metadata: Metadata = {
  title: "KAIROS: what is one grain of paddy worth?",
  description: "Live weather, satellite maps, mandi prices and a farm's own records in one place, for paddy farmers in the Krishna delta.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#1558b0", width: "device-width", initialScale: 1 };

export default function GrainLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" suppressHydrationWarning><body>{children}</body></html>;
}
