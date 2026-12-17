"use client";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";

/** Public footer: dark moss ground, a wordmark set at full width, site and workspace links, data credits.
 *  `dyed` (overview only) wears the indigo of the part above it; styles in styles/dye-overview.css. */
export function SiteFooter({ dyed = false }: { dyed?: boolean }) {
  const { d } = useI18n();
  return (
    <footer className={dyed ? "v2-foot ovd dye-indigo" : "v2-foot"}>
      <div className="v2-in">
        <div className="v2-foot-top">
          <p className="v2-foot-tag">{d.pub2.footTag}</p>
          <nav aria-label={d.public.footerNav} className="v2-foot-nav">
            <div>
              <p className="v2-foot-h">{d.public.footerNav}</p>
              <ul>
                <li><Link href="/">{d.nav.overview}</Link></li>
                <li><Link href="/features">{d.nav.features}</Link></li>
                <li><Link href="/about">{d.nav.about}</Link></li>
                <li><Link href="/app/today">{d.nav.openDemo}</Link></li>
              </ul>
            </div>
            <div>
              <p className="v2-foot-h">{d.nav.workspace}</p>
              <ul>
                <li><Link href="/app/today">{d.nav.today}</Link></li>
                <li><Link href="/app/maps">{d.nav.maps}</Link></li>
                <li><Link href="/app/farm/weather">{d.routes.weather.title}</Link></li>
                <li><Link href="/app/more/help">{d.more.help.title}</Link></li>
              </ul>
            </div>
          </nav>
        </div>
        <p className="v2-wordmark" aria-hidden>KAIROS</p>
        <div className="v2-foot-bar">
          <p>{d.public.footerScope}</p>
          <p>{d.public.privacyNote}</p>
          <p className="v2-credits">{d.pub2.credits}</p>
        </div>
      </div>
    </footer>
  );
}
