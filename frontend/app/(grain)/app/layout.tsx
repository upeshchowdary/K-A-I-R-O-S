import "@fontsource-variable/inter/opsz.css";
import { cookies } from "next/headers";
import { NowProvider } from "@/grain/app/now";
import { Shell } from "@/inside/Shell";
import "@/inside/inside.css";
import { I18nProvider } from "@/lib/i18n";

export const dynamic = "force-dynamic";

/** The inside of KAIROS. In development the cookie `kairos-at` stops the clock, to look at a page at any hour. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const at = process.env.NODE_ENV === "production" ? undefined : (await cookies()).get("kairos-at")?.value;
  // eslint-disable-next-line react-hooks/purity -- the server's clock starts the page, once per request
  return <NowProvider initial={at ? Date.parse(at) : Date.now()} still={!!at}><I18nProvider initial="en"><Shell>{children}</Shell></I18nProvider></NowProvider>;
}
