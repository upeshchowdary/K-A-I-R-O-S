import { cookies } from "next/headers";
import { NowProvider } from "@/grain/app/now";
import { Shell } from "@/inside/Shell";
import "@/inside/inside.css";
import { I18nProvider } from "@/lib/i18n";

/** Made ahead and kept near the visitor; made again in the background at most once a minute. The clock below starts from the page's own time and is put right on the device. */
export const revalidate = 60;

/** The page as it is sent shows the sample farm. Somebody with an account must not see that flash by: their page is shown when their own farm is in it (inside/help/Mine.tsx). */
const OWN = `try{var o=localStorage.getItem("mine.owner");o&&o!=="demo"&&(document.documentElement.dataset.mine="")}catch(e){}`;

/** The inside of KAIROS. In development the cookie `kairos-at` stops the clock, to look at a page at any hour. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const at = process.env.NODE_ENV === "production" ? undefined : (await cookies()).get("kairos-at")?.value;
  // eslint-disable-next-line react-hooks/purity -- the server's clock starts the page
  const now = at ? Date.parse(at) : Date.now();
  return <NowProvider initial={now} still={!!at}><script dangerouslySetInnerHTML={{ __html: OWN }} />{!at && <script dangerouslySetInnerHTML={{ __html: `Date.now()-${now}>18e5&&(document.documentElement.dataset.old="")` }} />}<I18nProvider initial="en"><Shell>{children}</Shell></I18nProvider></NowProvider>;
}
