import { cookies } from "next/headers"; import { I18nProvider } from "@/lib/i18n"; import { Frame } from "@/grain/app/Frame"; import { NowProvider } from "@/grain/app/now"; import "@/grain/app/app.css";
export const dynamic = "force-dynamic";
/** The inside of KAIROS. The server's clock starts every page, so the light on the field is right from the first paint. In development the cookie `kairos-at` stops the clock at any moment, for looking at a page at dawn or in the evening. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const at = process.env.NODE_ENV === "production" ? undefined : (await cookies()).get("kairos-at")?.value; const now = at ? Date.parse(at) : Date.now();
  return <NowProvider initial={now} still={!!at}><I18nProvider initial="en"><Frame>{children}</Frame></I18nProvider></NowProvider>;
}
