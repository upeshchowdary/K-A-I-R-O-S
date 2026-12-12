"use client";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { Logo } from "@/components/brand/Logo";

export function StoryFooter() {
  const { d } = useI18n();
  return (
    <footer className="story-foot">
      <div className="ch-in foot-grid">
        <div>
          <Logo href="/" />
          <p className="meta" style={{ maxWidth: "46ch", marginTop: 12 }}>{d.public.footerScope}</p>
        </div>
        <nav aria-label="Story navigation">
          <p className="foot-h">Explore</p>
          <ul>
            <li><Link href="/">{d.nav.overview}</Link></li>
            <li><Link href="/features">{d.nav.features}</Link></li>
            <li><Link href="/about">{d.nav.about}</Link></li>
            <li><Link href="/demo/start">{d.nav.openDemo}</Link></li>
          </ul>
        </nav>
        <nav aria-label="Workspace navigation">
          <p className="foot-h">Workspace</p>
          <ul>
            <li><Link href="/demo/start">Configure Workspace</Link></li>
            <li><Link href="/app/today">{d.nav.today}</Link></li>
            <li><Link href="/app/maps">{d.nav.maps}</Link></li>
            <li><Link href="/app/more/help">{d.more.help.title}</Link></li>
          </ul>
        </nav>
      </div>
      <div className="ch-in foot-bar">
        <span>Illustrative prototype · AVIO FarmMargin AI</span>
        <span>{d.public.privacyNote}</span>
      </div>
    </footer>
  );
}
