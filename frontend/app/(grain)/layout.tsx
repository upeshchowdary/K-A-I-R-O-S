import type { Metadata, Viewport } from "next";
import "@/grain/styles/type.css";
import "@/grain/styles/base.css";
import "@/grain/styles/moves.css";
import { SHARE, SITE } from "@/lib/site";
import { Wake } from "./Wake";

/** The farm and account pages are nobody else's business: only a page that says so (lib/site.ts) is listed by search engines. */
export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  applicationName: "KAIROS",
  openGraph: { siteName: "KAIROS", images: SHARE },
  title: "KAIROS: what is one grain of paddy worth?",
  description: "Live weather, satellite maps, mandi prices and a farm's own records in one place, for farmers in Andhra Pradesh.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#1558b0", width: "device-width", initialScale: 1 };

/** A link marked `data-soon` is opened behind the scenes when the hand rests on it, so pressing it shows a page that is already there. */
const SOON = JSON.stringify({ prerender: [{ where: { selector_matches: "a[data-soon]" }, eagerness: "moderate" }], prefetch: [{ where: { href_matches: "/sign-in" }, eagerness: "moderate" }] });

export default function GrainLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><link rel="preload" href="/fonts/archivo.woff2" as="font" type="font/woff2" crossOrigin="anonymous" /><link rel="preload" href="/fonts/archivo-rupee.woff2" as="font" type="font/woff2" crossOrigin="anonymous" /><script type="speculationrules" dangerouslySetInnerHTML={{ __html: SOON }} /></head><body>{children}<Wake /></body></html>;
}
