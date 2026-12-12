import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope";
import "@fontsource-variable/fraunces/full.css";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n";
import { Prefs } from "@/components/layout/Prefs";

export const metadata: Metadata = {
  title: { default: "KAIROS — Every season. Every decision.", template: "%s · KAIROS" },
  description: "KAIROS brings field telemetry, regional markets, verified farm accounting, and human-approved actions into one calm agricultural intelligence platform.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#f4f2ea", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <I18nProvider initial="en">
          <Prefs />
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
