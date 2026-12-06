import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import "@fontsource-variable/manrope";
import "@fontsource-variable/fraunces/full.css";
import "@fontsource-variable/noto-sans-telugu";
import "@fontsource-variable/noto-sans-devanagari";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n";
import { isLocale, LOCALE_COOKIE, type Locale } from "@/lib/i18n/types";
import { Prefs } from "@/components/layout/Prefs";

export const metadata: Metadata = {
  title: { default: "KAIROS — Every season. Every decision.", template: "%s · KAIROS demo" },
  description: "KAIROS brings field observations, market information and farm economics together. Frontend demo with illustrative local data only.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const c = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale: Locale = isLocale(c) ? c : "en";
  return (
    <html lang={locale} suppressHydrationWarning>
      <body>
        <I18nProvider initial={locale}>
          <Prefs />
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
